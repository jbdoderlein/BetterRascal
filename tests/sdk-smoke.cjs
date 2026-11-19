'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {chromium} = require('playwright');

async function main() {
  const root = path.resolve(__dirname, '..');
  const server = spawn('python3', [path.join(root, 'scripts/serve.py'), '--port', '0']);
  const base = await new Promise((resolve, reject) => {
    let output = '';
    server.stdout.on('data', chunk => {
      output += chunk;
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) resolve(match[0]);
    });
    server.on('error', reject);
    server.on('exit', code => reject(new Error(`Server exited: ${code}. Build dist/ first.`)));
  });
  server.stderr.resume();
  let browser;
  try {
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox']});
    const page = await browser.newPage();
    // Use a packaged page so that the check also works below a URL prefix.
    await page.goto(base + '/runtime/manifest.json');
    const report = await page.evaluate(async () => {
      const sdk = await import('./index.js');
      const manifest = await (await fetch('./manifest.json')).json();
      const exports = ['RascalRuntime', 'mountContent', 'launchSalix'].map(name => [name, typeof sdk[name]]);
      const runtime = new sdk.RascalRuntime({wasmURL:sdk.wasmURL});
      try {
        await runtime.ready;
        const workspace = {active:'test:///Smoke.rsc', modules:[{source:'test:///Smoke.rsc', code:'module Smoke\nint answer()=42;'}]};
        const result = await runtime.evaluate({source:'test:///command', code:'answer();', workspace});
        return {version:manifest.version, exports, urlObject:sdk.wasmURL instanceof URL,
          wasmPath:sdk.wasmURL.pathname, result};
      } finally { runtime.dispose(); }
    });
    assert.equal(typeof report.version, 'string');
    assert.ok(report.version.length);
    assert.deepEqual(report.exports, [['RascalRuntime','function'], ['mountContent','function'], ['launchSalix','function']]);
    assert.equal(report.urlObject, true);
    assert.equal(report.wasmPath, '/runtime/rascal_wasm_interpreter.wasm');
    assert.equal(report.result.diagnostic, null, JSON.stringify(report.result));
    assert.equal(report.result.value, '42');
    console.log(`Packaged SDK smoke passed. Version: ${report.version}`);
  } finally {
    if (browser) await browser.close();
    server.kill();
    await once(server, 'exit');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
