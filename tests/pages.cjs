'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require('playwright');

(async () => {
  const dist = path.resolve(__dirname, '../dist');
  const prefix = '/BetterRascal/';
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!pathname.startsWith(prefix)) { res.writeHead(404).end(); return; }
    const file = path.resolve(dist, pathname.slice(prefix.length) || 'index.html');
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.wasm':'application/wasm'};
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox']});
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}${prefix}`);
    await page.waitForFunction(() => document.getElementById('status').textContent === 'Error');
    assert.match(await page.locator('#output').textContent(), /This REPL requires SharedArrayBuffer/);
    assert.equal(await page.evaluate(() => crossOriginIsolated), false);
    assert.equal(await page.locator('.CodeMirror').count() > 0, true);
    const sdk = await page.evaluate(async () => {
      const {wasmURL} = await import('./runtime/index.js');
      return {path:wasmURL.pathname, status:(await fetch(wasmURL)).status, registrations:(await navigator.serviceWorker.getRegistrations()).length};
    });
    assert.deepEqual(sdk, {path:'/BetterRascal/runtime/rascal_wasm_interpreter.wasm', status:200, registrations:0});
    assert.deepEqual(errors, []);
    console.log('Pages staging check passed: URL prefix, SDK asset, and expected isolation error. No service worker.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
