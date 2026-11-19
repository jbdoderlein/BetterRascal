'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');

async function main() {
  const scripts = new Map(['codemirror6.js', 'rascal.js', 'editor.js'].map(name => ['/' + name, path.join(root, 'src/js', name)]));
  const server = http.createServer((request, response) => {
    const file = scripts.get(request.url);
    if (file) {
      response.writeHead(200, {'Content-Type': 'text/javascript'});
      response.end(fs.readFileSync(file));
    } else if (request.url === '/') {
      response.writeHead(200, {'Content-Type': 'text/html'});
      response.end('<!doctype html><html><head><style>:root{--code-keyword:rgb(255,0,0);--code-string:rgb(0,128,0);--code-comment:rgb(128,128,128);--code-number:rgb(0,0,255);--code-meta:rgb(128,0,128)}#editor{height:400px}</style></head><body><div id="editor"></div><script src="/codemirror6.js"></script><script src="/rascal.js"></script><script src="/editor.js"></script></body></html>');
    } else { response.writeHead(404); response.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  const errors = [];
  try {
    browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox']});
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    const metadata = await page.evaluate(() => {
      const cases = [
        ['module Main\nint x=1;', 'Main'],
        ['// module Wrong\n/* module Fake */\nmodule a::\\syntax', 'a::syntax'],
        ['@license /* comment */ {module Fake {nested} text} @doc{module Wrong}\nmodule actual::Main', 'actual::Main'],
        ['@doc{escaped \\} brace and {nested} module Fake}\nmodule Real', 'Real'],
        ['"module Fake"', null], ['/* module Fake */', null], ['module', null], ['module a::', null],
        ['str fake="module Fake";\nmodule Wrong', null],
        ['@doc{module Fake\ninside text}\nmodule actual::\\module', 'actual::module'],
      ];
      return cases.map(([source, expected]) => [source, RascalLanguage.getModuleName(source), expected]);
    });
    for (const [source, actual, expected] of metadata) assert.equal(actual, expected, source);

    const behavior = await page.evaluate(() => {
      window.events = {changes: [], submits: [], saves: []};
      window.editor = new RascalEditor(document.getElementById('editor'), {
        value: 'module Main\nint answer()=42;', label: 'Module Main', autocomplete: false,
        onChange(instance) {
          events.changes.push(instance.getValue());
          // The caller must be able to change metadata from a document notification.
          instance.setLabel('Module ' + instance.getModuleName());
        },
        onSubmit(instance) { events.submits.push(instance.getValue()); },
        onSave(instance) { events.saves.push(instance.getValue()); },
      });
      const initial = events.changes.length;
      editor.setValue('module Renamed\nint answer()=43;');
      const afterEdit = events.changes.length;
      editor.view.dispatch({selection: {anchor: 0, head: 6}});
      editor.setAutocomplete(true);
      editor.setLabel('Accessible editor');
      editor.requestMeasure();
      editor.focus();
      return {initial, afterEdit, final: events.changes.length, label: editor.view.contentDOM.getAttribute('aria-label'),
        module: editor.getModuleName(), focus: editor.hasFocus(), selection: editor.hasSelection()};
    });
    assert.deepEqual(behavior, {initial: 0, afterEdit: 1, final: 1, label: 'Accessible editor', module: 'Renamed', focus: true, selection: true});
    await page.keyboard.press('Control+Enter');
    await page.keyboard.press('Control+s');
    assert.deepEqual(await page.evaluate(() => [events.submits, events.saves]), [['module Renamed\nint answer()=43;'], ['module Renamed\nint answer()=43;']]);
    await page.keyboard.press('Control+z');
    assert.equal(await page.evaluate(() => editor.getValue()), 'module Main\nint answer()=42;');

    await page.evaluate(() => { editor.setAutocomplete(false); editor.setValue('mod'); editor.view.dispatch({selection: {anchor: 3}}); editor.focus(); });
    await page.keyboard.press('u');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.cm-tooltip-autocomplete').count(), 0);
    await page.keyboard.press('Control+Space');
    await page.getByRole('option', {name: 'module', exact: true}).waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(() => { editor.setAutocomplete(true); editor.setValue('mod'); editor.view.dispatch({selection: {anchor: 3}}); });
    await page.keyboard.press('u');
    await page.getByRole('option', {name: 'module', exact: true}).waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(() => { editor.setValue('// modu'); editor.view.dispatch({selection: {anchor: 7}}); });
    await page.keyboard.press('Control+Space');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.cm-tooltip-autocomplete').count(), 0);

    await page.evaluate(() => { editor.setValue(''); editor.focus(); });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => editor.getValue()), '  ');
    await page.keyboard.press('Backspace');
    assert.equal(await page.evaluate(() => editor.getValue()), '');
    await page.keyboard.press('(');
    assert.equal(await page.evaluate(() => editor.getValue()), '()');
    await page.keyboard.press('Control+f');
    await page.locator('.cm-search input').first().waitFor();
    await page.keyboard.press('Escape');

    await page.evaluate(() => editor.setValue('module Main\n// module Fake\nstr text="module Fake";\nint answer=42;'));
    const colors = await page.locator('.cm-line span').evaluateAll(nodes => nodes.map(node => [node.textContent, getComputedStyle(node).color]));
    assert.ok(colors.some(([text, color]) => text === 'module' && color === 'rgb(255, 0, 0)'), JSON.stringify(colors));
    assert.ok(colors.some(([text, color]) => text.includes('// module Fake') && color === 'rgb(128, 128, 128)'), JSON.stringify(colors));
    assert.ok(colors.some(([text, color]) => text.includes('module Fake') && color === 'rgb(0, 128, 0)'), JSON.stringify(colors));
    assert.ok(colors.some(([text, color]) => text === '42' && color === 'rgb(0, 0, 255)'), JSON.stringify(colors));
    await page.evaluate(() => editor.destroy());
    assert.equal(await page.locator('.cm-editor').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Editor checks passed: module headers, synchronous metadata callbacks, keyboard actions, undo, completion, indentation, brackets, search, highlighting, accessibility, and destruction.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
