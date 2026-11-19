'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium, firefox} = require('playwright');

(async () => {
  const dist = path.resolve(__dirname, '../dist');
  const prefix = '/BetterRascal/';
  let workerVersion = 1;
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    res.setHeader('Access-Control-Allow-Origin', '*'); // GitHub Pages supplies this header.
    if (!pathname.startsWith(prefix)) { res.writeHead(404).end(); return; }
    if (pathname === prefix + 'modules/Probe.rsc') {
      res.setHeader('Content-Type', 'text/plain');res.end('module Probe\nimport IO;\nint answer()=73;\nstr resourceText()=readFile(|project://probe/config.txt|);');return;
    }
    if (pathname === prefix + 'project/config.txt') { res.end('Pages resource');return; }
    const file = path.resolve(dist, pathname.slice(prefix.length) || 'index.html');
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.wasm':'application/wasm'};
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    if (pathname.endsWith('/isolation-worker.js')) { res.end(fs.readFileSync(file, 'utf8') + `\n// Test revision ${workerVersion}\n`);return; }
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = process.argv.includes('--firefox') ? await firefox.launch({headless:true})
      : await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox']});
    const page = await browser.newPage();const errors=[];let navigations=0;
    page.on('pageerror', error => errors.push(error.message));
    page.on('framenavigated', frame => { if(frame===page.mainFrame())navigations++; });
    page.on('dialog', dialog => dialog.accept());
    const url = `http://127.0.0.1:${server.address().port}${prefix}`;
    const ready = () => page.waitForFunction(() => document.getElementById('status')?.textContent === 'Ready', {}, {timeout:60000});
    await page.goto(url);await ready();
    assert.equal(navigations,2,'The first visit must reload exactly once.');
    assert.equal(await page.evaluate(()=>crossOriginIsolated),true);
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.scriptURL.endsWith('/BetterRascal/isolation-worker.js')),true);
    const evaluate = async code => {
      await page.locator('#userinput').fill(code);await page.locator('#userinput').press('Control+Enter');await ready();
      const entry=page.locator('.entry').last();
      return {value:await entry.locator('.value').allTextContents(),diagnostic:await entry.locator('.diagnostic').allTextContents()};
    };
    assert.deepEqual(await evaluate('int kept=42;'),{value:['42'],diagnostic:[]});
    await page.locator('#userinput').fill('{ while(true){int n=1;} }');
    await page.locator('#userinput').press('Control+Enter');
    await page.waitForFunction(()=>document.getElementById('status').textContent==='Running');
    await page.locator('#userinput').press('Control+c');await ready();
    assert.match(await page.locator('.entry').last().textContent(),/Interrupted/);
    assert.deepEqual(await evaluate('kept;'),{value:['42'],diagnostic:[]});
    const resource = await page.evaluate(async () => {
      const sdk=await import('./runtime/index.js');
      const runtime=new sdk.RascalRuntime({wasmURL:sdk.wasmURL,entryModule:'Probe',moduleRoots:['./modules/'],projectRoots:{probe:'./project/'}});
      try {
        await runtime.ready;
        return await runtime.evaluate({source:'test:///pages',code:'<answer(),resourceText()>;'});
      } finally { runtime.dispose(); }
    });
    assert.equal(resource.diagnostic,null,JSON.stringify(resource));
    assert.equal(resource.value,'<73,"Pages resource">');
    if (process.argv.includes('--salix')) {
      const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/counter-source.json')));
      await page.evaluate(async workspace => {
        const {RascalRuntime,mountContent,wasmURL}=await import('./runtime/index.js');
        window.previewRuntime=new RascalRuntime({wasmURL});await previewRuntime.ready;
        const result=await previewRuntime.evaluate({source:'test:///pages-counter',code:'counterWebApp();',workspace,captureContent:true});
        if(result.diagnostic)throw Error(JSON.stringify(result.diagnostic));
        const target=document.createElement('div');target.id='pages-preview';target.style.cssText='position:fixed;inset:0;width:600px;height:500px;z-index:9999';document.body.append(target);
        window.counter=await mountContent({runtime:previewRuntime,preview:result.preview,target,assetRoots:{'/salix/':new URL('./libraries/salix/assets/salix/',location.href).href}});
      },fixture);
      const frame=page.frameLocator('#pages-preview iframe');
      await frame.locator('span').filter({hasText:/^0$/}).waitFor();
      await frame.locator('button').first().click();
      await frame.locator('span').filter({hasText:/^1$/}).waitFor();
      await page.evaluate(async()=>{await counter.close();previewRuntime.dispose();document.getElementById('pages-preview').remove();});
    }
    // A changed worker activates without reloading or discarding the current REPL.
    workerVersion++;
    await page.evaluate(async()=>{
      const registration=await navigator.serviceWorker.getRegistration();
      await new Promise(async(resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Worker update timed out.')),15000);
        navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timer);resolve();},{once:true});
        try{await registration.update();}catch(error){clearTimeout(timer);reject(error);}
      });
    });
    assert.equal(navigations,2);
    assert.deepEqual(await evaluate('kept;'),{value:['42'],diagnostic:[]});
    await page.reload();await ready();assert.equal(navigations,3,'A repeat visit must not trigger another reload.');
    assert.equal(await page.evaluate(()=>crossOriginIsolated),true);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('betterrascal-isolation-reload')),null);
    assert.deepEqual(await evaluate('increment(4);'),{value:['5'],diagnostic:[]});
    assert.deepEqual(errors,[]);
    console.log('Pages isolation passed: first visit, repeat visit, worker update, REPL, interruption, lazy modules, project resources'+(process.argv.includes('--salix')?', Salix frame.':'.'));
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
