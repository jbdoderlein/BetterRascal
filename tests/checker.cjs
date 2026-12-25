'use strict';

const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const path = require('node:path');
const {chromium} = require('playwright');

async function main() {
  const server = spawn('python3', [path.join(__dirname, '../scripts/serve.py'), '--port', '0']);
  server.stderr.resume();
  let browser;
  try {
    let output = '';
    for await (const chunk of server.stdout) {
      output += chunk;
      if (/http:\/\/127\.0\.0\.1:\d+/.test(output)) break;
    }
    const base = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(base, 'Build dist/ before running the checker test.');
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      args: ['--no-sandbox'],
    });
    const page = await browser.newPage();
    const workers = [];
    const errors = [];
    const checkerRequests = [];
    const modelRequests = [];
    const isInterpreter = worker => !new URL(worker.url()).pathname.endsWith('/resource-io.js');
    page.on('worker', worker => { if (isInterpreter(worker)) workers.push(worker); });
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/checker/workspace.json')) checkerRequests.push(request);
      if (path.includes('/checker/models/')) modelRequests.push(path);
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    await page.waitForFunction(() => document.getElementById('status').textContent === 'Ready');
    assert.equal(workers.length, 1, 'Start only the REPL worker by default.');

    const editor = page.locator('.code-box:not([hidden]) .cm-content');
    const status = page.locator('#checker-status');
    const settings = page.getByRole('button', {name: 'Settings and help'});
    const optIn = page.getByRole('checkbox', {name: 'Type check on save'});
    const closeSettings = page.getByRole('button', {name: 'Close settings and help'});
    const invalid = 'module CheckerExample\n// 😀\nint answer() = "oops";';
    const valid = invalid.replace('"oops"', '42');
    const setSource = source => page.evaluate(code => editors[current_editor()].setValue(code), source);
    const save = () => editor.press('Control+s');
    const coordinates = text => page.evaluate(token => {
      const view = editors[current_editor()].view;
      const position = view.state.doc.toString().indexOf(token);
      const first = view.coordsAtPos(position);
      const next = view.coordsAtPos(position + 1);
      return {x: (first.left + next.left) / 2, y: (first.top + first.bottom) / 2};
    }, text);
    const hover = async text => {
      const {x, y} = await coordinates(text);
      await page.mouse.move(x, y);
    };
    const clickDefinition = async (text, modifier = 'Control') => {
      const {x, y} = await coordinates(text);
      await page.keyboard.down(modifier);
      try { await page.mouse.click(x, y); } finally { await page.keyboard.up(modifier); }
    };
    const example = await page.evaluate(() => editors[current_editor()].getValue());

    await setSource(invalid);
    await save();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('betterrascal-workspace')));
    assert.equal(saved.files.find(file => file.key === saved.active)?.code, invalid);
    assert.equal(workers.length, 1, 'A save with the setting off starts no checker worker.');
    assert.equal(await status.textContent(), '');
    await settings.click();
    await optIn.waitFor({timeout: 5000});
    assert.equal(await optIn.isChecked(), false);
    await optIn.check();
    await closeSettings.click();

    await setSource(valid);
    await page.locator('#userinput').fill('6 * 7;');
    await page.locator('#userinput').press('Control+Enter');
    await page.locator('.entry .value').filter({hasText: /^42$/}).waitFor();
    assert.equal(workers.length, 1, 'Opt-in, edits, and REPL commands wait for a save.');
    assert.equal(checkerRequests.length, 0, 'Wait for the first save to request checker sources.');

    await setSource(invalid.replace('"oops"', 'false'));
    await Promise.all([page.waitForEvent('worker', {predicate: isInterpreter, timeout: 15000}), save()]);
    await status.filter({hasText: /loading|checking|starting/i}).waitFor();
    assert.equal(workers.length, 2, 'Checking starts a separate worker.');
    await setSource(invalid);
    await save();
    await page.locator('#userinput').fill('6 * 8;');
    await page.locator('#userinput').press('Control+Enter');
    await page.locator('.entry .value').filter({hasText: /^48$/}).waitFor();
    await status.filter({hasText: /No errors|\d+ errors?|Cannot check/}).waitFor({timeout: 95000});
    assert.equal(await status.textContent(), 'CheckerExample.rsc · 1 error', errors.join('\n'));
    const squiggles = page.locator('.code-box:not([hidden]) .cm-lintRange-error');
    assert.equal((await squiggles.allTextContents()).join(''), '"oops"');
    await page.getByRole('button', {name: /Return type .*int.* found .*str/}).click();
    const selected = await page.evaluate(() => {
      const state = editors[current_editor()].view.state;
      const {from, to} = state.selection.main;
      return state.sliceDoc(from, to);
    });
    assert.equal(selected, '"oops"', 'Select the last saved range after a Unicode character.');

    await setSource(valid);
    await status.filter({hasText: /save to check/i}).waitFor();
    assert.equal(await page.locator('#checker-diagnostics').isVisible(), false);
    assert.equal(await squiggles.count(), 0, 'Edits clear marks for the saved version.');
    await save();
    await status.filter({hasText: /no (?:type )?errors|no (?:type )?issues/i}).waitFor();
    await hover('42');
    const type = page.locator('.rascal-type-hover');
    await type.filter({hasText: /^int$/}).waitFor({timeout: 5000});
    await setSource(valid + '\n');
    await type.waitFor({state: 'hidden'});
    assert.equal(workers.length, 2, 'Later saves reuse the checker worker.');
    assert.equal(checkerRequests.length, 1, 'Reuse the loaded checker sources.');
    for (const source of [example, example + "\n// Don't stop at an apostrophe.\n", '\n' + example + '\nalias A = int;\n// End of module.\n']) {
      await setSource(source);
      await save();
      await status.filter({hasText: 'Main.rsc · No errors'}).waitFor();
    }
    assert.deepEqual(modelRequests, [], 'Modules without imports fetch no type models.');
    await setSource('module Main\n\nint increment(int n) = n + 1;\n\nint x = increment("yo");');
    await save();
    await status.filter({hasText: /No errors|\d+ errors?|Cannot check/}).waitFor();
    assert.equal(await status.textContent(), 'Main.rsc · 1 error');
    assert.equal((await squiggles.allTextContents()).join(''), '"yo"');
    await page.getByRole('button', {name: /Argument 0 should have type `int`, found `str`/}).click();
    const argument = await page.evaluate(() => {
      const {doc, selection} = editors[current_editor()].view.state;
      return doc.sliceString(selection.main.from, selection.main.to);
    });
    assert.equal(argument, '"yo"', 'Select the incorrect argument.');
    await setSource('module Main\nimport Map;\npublic set[int] keys(map[int,str] input) = domain(input);\n');
    await save();
    await status.filter({hasText: 'Main.rsc · No errors'}).waitFor();
    assert.deepEqual(modelRequests, ['/runtime/checker/models/Map.tpl']);
    await setSource('module CheckerExample\nimport UnknownCheckerDependency;\nint answer() = 42;');
    await save();
    await status.filter({hasText: /Cannot check.*UnknownCheckerDependency.*saved local module/i}).waitFor();
    await setSource('module CheckerExample\nint answer() = ;');
    await save();
    await page.getByRole('button', {name: /Syntax error at line 2, column \d+\./}).waitFor();

    const definitionSource = [
      'module demo::Support', '// 😀', 'public int increment(int n) = n + 1;',
      'public int pick(int n) = n;', 'public str pick(str s) = s;',
    ].join('\n');
    const callerSource = [
      'module DefinitionCaller', 'import demo::Support;', 'import List;', '// 😀',
      'int answer() = increment(41) + size([1, 2]);', 'int emptySize() = size([]);', '',
    ].join('\n');
    await page.getByRole('button', {name: 'New module'}).click();
    await setSource(definitionSource);
    await save();
    const supportTab = page.getByRole('tab', {name: 'Support.rsc'});
    await page.getByRole('button', {name: 'New module'}).click();
    await setSource(callerSource);
    await save();
    const callerTab = page.getByRole('tab', {name: /DefinitionCaller\.rsc/});
    await status.filter({hasText: 'DefinitionCaller.rsc · No errors'}).waitFor();
    assert.ok(modelRequests.includes('/runtime/checker/models/List.tpl'));
    await clickDefinition('increment');
    assert.equal(await supportTab.getAttribute('aria-selected'), 'true');
    const definitionText = await page.evaluate(() => {
      const {doc, selection} = editors[current_editor()].view.state;
      return doc.sliceString(selection.main.from, selection.main.to);
    });
    assert.equal(definitionText, 'increment');
    await callerTab.click();
    await clickDefinition('increment', 'Meta');
    assert.equal(await supportTab.getAttribute('aria-selected'), 'true');
    await callerTab.click();
    await setSource(callerSource.replace('// 😀', '// Edited 😀'));
    await clickDefinition('increment');
    assert.equal(await callerTab.getAttribute('aria-selected'), 'true', 'An edited caller clears its links.');
    await setSource(callerSource);
    await supportTab.click();
    await setSource(definitionSource.replace('// 😀', '// Edited 😀'));
    await callerTab.click();
    await clickDefinition('increment');
    assert.equal(await callerTab.getAttribute('aria-selected'), 'true', 'An edited target clears incoming links.');

    await supportTab.click();
    await setSource(definitionSource);
    await callerTab.click();
    await setSource(callerSource + 'value reference = pick;\n');
    await save();
    await status.filter({hasText: 'DefinitionCaller.rsc · No errors'}).waitFor();
    await clickDefinition('pick');
    const chooser = page.getByRole('dialog', {name: 'Go to definition'});
    assert.deepEqual(await chooser.locator('li button').allTextContents(),
      ['Support.rsc:4:12', 'Support.rsc:5:12']);
    await chooser.getByRole('button', {name: 'Support.rsc:5:12'}).click();
    assert.equal(await supportTab.getAttribute('aria-selected'), 'true');
    const picked = await page.evaluate(() => {
      const {doc, selection} = editors[current_editor()].view.state;
      return doc.lineAt(selection.main.from).text;
    });
    assert.equal(picked, 'public str pick(str s) = s;');

    await settings.click();
    await Promise.all([workers[1].waitForEvent('close'), optIn.uncheck()]);
    await closeSettings.click();
    assert.equal(await status.textContent(), '');
    assert.equal(await page.locator('#checker-diagnostics').isVisible(), false);
    await save();
    assert.equal(workers.length, 2, 'A later save with opt-in off starts no worker.');
    assert.deepEqual(errors, []);
    console.log('Checker opt-in, diagnostics, type hover, and definition navigation passed.');
  } finally {
    await browser?.close();
    if (server.exitCode === null) {
      server.kill();
      await once(server, 'exit');
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
