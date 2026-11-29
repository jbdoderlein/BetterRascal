'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {chromium,firefox} = require('playwright');

async function main() {
  const root=path.resolve(__dirname,'..');
  const server=spawn('python3',[path.join(root,'scripts/serve.py'),'--port','0']);
  const base=await new Promise((resolve,reject)=>{
    let output='';
    server.stdout.on('data',chunk=>{
      output+=chunk;
      const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if(match)resolve(match[0]);
    });
    server.on('error',reject);
    server.on('exit',code=>reject(new Error(`Server exited: ${code}`)));
  });
  server.stderr.resume();
  let browser;
  try {
    browser=process.argv.includes('--firefox') ? await firefox.launch({headless:true})
      : await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
    const errors=[], requests=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{assert.ok(request.url().startsWith(base),request.url());requests.push(new URL(request.url()).pathname);});
    page.on('dialog',dialog=>dialog.accept());
    // Supply one local pack through HTTP routes. No runtime source checkout is required.
    const pack = {name:'sample', version:'1', dependencies:[], moduleRoot:'src/',
      projectRoots:{sample:'project/'}, assetRoots:{'/sample/':'assets/'}};
    await page.route(base+'/libraries.json', route=>route.fulfill({json:[pack]}));
    await page.route(base+'/libraries/sample/project/config.txt',route=>route.fulfill({contentType:'text/plain',body:'browser project'}));
    await page.route(base+'/libraries/sample/src/PackProbe.rsc',route=>route.fulfill({contentType:'text/plain',body:'module PackProbe\nint packAnswer()=73;'}));
    await page.goto(base);
    const ready=()=>page.waitForFunction(()=>document.getElementById('status').textContent==='Ready');
    await ready();
    let checks=0;
    assert.equal(await page.locator('.cm-editor').count(),1);
    assert.equal(await page.evaluate(()=>typeof window.CodeMirror), 'undefined');
    assert.equal(await page.evaluate(()=>typeof window.M), 'undefined');checks++;
    async function setModule(code) {
      await page.evaluate(code=>window.editors[window.current_editor()].setValue(code),code);
    }
    async function evaluate(code) {
      await page.locator('#userinput').fill(code);
      await page.locator('#userinput').press('Control+Enter');
      await ready();
      const entry=page.locator('.entry').last();
      return {value:await entry.locator('.value').allTextContents(),diagnostic:await entry.locator('.diagnostic').allTextContents()};
    }
    async function value(code,expected) {
      const result=await evaluate(code);
      assert.deepEqual(result.diagnostic,[],JSON.stringify(result));
      assert.deepEqual(result.value,[expected],code);checks++;
    }
    assert.equal(await page.locator('#run,#interrupt,.repl-heading,.repl-actions,.tab-state').count(),0);
    assert.equal(await page.locator('#output').textContent(),'');checks++;
    await value('increment(4);','5');
    assert.deepEqual((await evaluate('import Main;')).diagnostic,[]);checks++;
    assert.equal(await page.locator('.notice').count(),0);checks++;
    assert.deepEqual((await evaluate('import IO;')).diagnostic,[]);checks++;
    await value('readFile(|project://sample/config.txt|);','"browser project"');
    await value('[x*x | x <- [1,2,3]];','[1,4,9]');
    assert.ok(!requests.some(p=>p.endsWith('PackProbe.rsc')));
    assert.deepEqual((await evaluate('import PackProbe;')).diagnostic,[]);checks++;
    await value('packAnswer();','73');
    assert.ok(requests.includes('/libraries/sample/src/PackProbe.rsc'));checks++;
    await page.locator('#userinput').fill('int triple(int n) {');
    await page.locator('#userinput').press('Enter');
    await ready();
    assert.equal(await page.locator('#userinput').inputValue(),'int triple(int n) {\n',await page.locator('#output').textContent());checks++;
    await page.locator('#userinput').fill('int triple(int n) {\nreturn n*3;\n}');
    await page.locator('#userinput').press('Enter');
    await ready();
    await value('triple(3);','9');
    const originalTab=await page.evaluate(()=>document.querySelector('#editor-files a.active').id);
    await page.locator('#new').click();
    await setModule('@synopsis{module Decoy {text}}\n/* module Other */\nmodule browser::SyntaxProbe\n');
    assert.equal(await page.locator('#editor-files a.active > span').first().textContent(),'SyntaxProbe.rsc *');checks++;
    assert.equal(await page.locator('.code-box:not([hidden]) .cm-content').getAttribute('aria-label'),'Module SyntaxProbe.rsc');checks++;
    await page.evaluate(()=>{const editor=editors[current_editor()];editor.focus();editor.view.dispatch({selection:{anchor:editor.view.state.doc.length}});});
    await page.keyboard.type('lex');
    await page.keyboard.press('Control+Space');
    await page.locator('.cm-tooltip-autocomplete').waitFor();
    assert.ok((await page.locator('.cm-completionLabel').allTextContents()).includes('lexical'));checks++;
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+f');
    await page.locator('.cm-search').waitFor();checks++;
    await page.keyboard.press('Escape');
    await page.locator('#editor-files a.active .close-tab').click();
    await page.locator(`#${originalTab}`).click();
    const boxes=await page.locator('#box_1,#box_2').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height};}));
    assert.ok(boxes[0].left<boxes[1].left && Math.abs(boxes[0].top-boxes[1].top)<2);checks++;
    await page.locator('#resizer').focus();
    await page.keyboard.press('ArrowLeft');
    assert.ok(await page.locator('#box_1').evaluate((node,width)=>node.getBoundingClientRect().width<width,boxes[0].width));checks++;
    await page.keyboard.press('ArrowRight');
    await value('int kept=40;','40');
    const source='module Main\n\npublic int factor=2;\nint multiply(int n)=n*factor;\nprivate int hidden()=factor;\n';
    await setModule(source);
    await page.evaluate(()=>{const cm=editors[current_editor()];cm.focus();const from=cm.view.state.doc.line(4).from;cm.view.dispatch({selection:{anchor:from,head:from+5}});});
    await page.keyboard.press('Control+Enter');
    await ready();
    assert.deepEqual(await page.locator('.entry').last().locator('.diagnostic').allTextContents(),[]);checks++;
    await value('multiply(3);','6');
    await value('Main::hidden();','2');
    assert.match((await evaluate('hidden();')).diagnostic.join('\n'),/UndeclaredVariable/);checks++;
    await value('factor=5;','5');
    await value('multiply(3);','15');
    await value('int(int) old=multiply;','int multiply(int);');
    await setModule(source.replace('factor=2','factor=3'));
    await value('multiply(3);','9');
    await value('old(3);','15');
    await value('kept+=1;','41');
    await setModule('module Main\n\nint broken=;');
    let result=await evaluate('kept+=100;');
    assert.equal(result.diagnostic.length,1);
    assert.match(result.diagnostic[0],/workspace:\/\//);
    assert.equal(await page.locator('#editor-files a.active').getAttribute('data-state'),'error');checks++;
    await setModule(source.replace('factor=2','factor=3'));
    await value('kept;','41');
    await setModule(source.replace('factor=2','factor=3')+'int badCall()=1/0;\n');
    result=await evaluate('badCall();');
    assert.match(result.diagnostic.join('\n'),/ArithmeticException/);
    assert.equal(await page.locator('#editor-files a.active').getAttribute('data-state'),'loaded');checks++;
    await setModule('module Main\nint replacement(int n)=n+10;');
    await value('replacement(2);','12');
    assert.match((await evaluate('multiply(2);')).diagnostic.join('\n'),/UndeclaredVariable/);checks++;
    await value('old(2);','10');
    await value('[<a,b> | [*int a,*int b] := [1,2]];','[<[],[1,2]>,<[1],[2]>,<[1,2],[]>]');
    await value('int guardCount=0;','0');
    await value('bool waiting(){guardCount+=1;while(true){guardCount+=0;}return true;}','bool waiting();');
    await page.locator('#userinput').fill('[*int a,*int b] := [1,2] && waiting();');
    await page.locator('#userinput').press('Control+Enter');
    await page.waitForFunction(()=>document.getElementById('userinput').getAttribute('aria-busy')==='true');
    await setModule('module Main\nint replacement(int n)=n+20;');
    await page.locator('#userinput').press('Control+c');
    await ready();
    assert.match(await page.locator('.entry').last().textContent(),/Interrupted/);checks++;
    await value('guardCount;','1');
    await value('kept;','41');
    await value('replacement(3);','23');
    await page.locator('#userinput').fill('replacement(4);');
    await page.locator('#userinput').press('Enter');
    await ready();
    assert.deepEqual(await page.locator('.entry').last().locator('.value').allTextContents(),['24']);checks++;
    await page.locator('#userinput').press('ArrowUp');
    assert.equal(await page.locator('#userinput').inputValue(),'replacement(4);');checks++;
    await page.locator('#userinput').fill('');
    await page.locator('#clear').click();
    assert.equal(await page.locator('.entry').count(),0);checks++;
    await value('kept;','41');
    await page.locator('#new').click();
    await setModule('module Second\nint second()=22;');
    assert.equal(await page.locator('#editor-files a.active > span').first().textContent(),'Second.rsc *');checks++;
    await value('second();','22');
    assert.deepEqual((await evaluate('import Second;')).diagnostic,[]);checks++;
    assert.match((await evaluate('replacement(1);')).diagnostic.join('\n'),/UndeclaredVariable/);checks++;
    await page.locator('#editor-files .tab').first().locator('a').click();
    await value('replacement(5);','25');
    await value('kept;','41');
    await page.locator('#file-upload').setInputFiles({name:'Opened.rsc',mimeType:'text/plain',buffer:Buffer.from('module Opened\nint opened()=33;')});
    await value('opened();','33');
    const downloadPromise=page.waitForEvent('download');
    await page.locator('#save').click();
    await page.locator('#save-form button[type=submit]').click();
    const download=await downloadPromise;
    assert.equal(download.suggestedFilename(),'Opened.rsc');checks++;
    await page.locator('#settings').click();
    await page.locator('#help').waitFor({state:'visible'});
    assert.equal(await page.locator('#help').evaluate(dialog=>dialog.tagName==='DIALOG' && dialog.open && dialog.contains(document.activeElement)),true);checks++;
    await page.locator('#layout-select').selectOption('V');
    const stacked=await page.locator('#box_1,#box_2').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
    assert.ok(stacked[1]>stacked[0]);checks++;
    await page.locator('#layout-select').selectOption('H');
    await page.locator('[data-zoom="editor:1"]').click();
    assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--editor-font-size')),'1.3em');checks++;
    await page.locator('[data-zoom="editor:-1"]').click();
    await page.locator('#theme-select').evaluate(select=>{select.value='mdn-like';select.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.ok(await page.locator('#css_theme').getAttribute('href').then(href=>href.endsWith('mdn-like.css')));checks++;
    await page.locator('#theme-select').evaluate(select=>{select.value='material';select.dispatchEvent(new Event('change',{bubbles:true}));});
    await page.locator('#reset').click();
    await ready();
    await page.locator('[data-close-dialog=help]').first().click();
    await value('opened();','33');
    assert.match((await evaluate('kept;')).diagnostic.join('\n'),/UndeclaredVariable/);checks++;
    assert.deepEqual((await evaluate('import Content;')).diagnostic,[]);checks++;
    const rich=await evaluate('html("\\<h2 id=rich-result\\>Hello\\</h2\\>\\<script\\>parent.document.body.dataset.injected=1;\\</script\\>");');
    assert.deepEqual(rich.diagnostic,[]);checks++;
    const contentEnabled=JSON.parse(fs.readFileSync(path.join(root,'dist/runtime/manifest.json'))).features.includes('browser-content');
    const frame=page.locator('.entry').last().locator('iframe');
    assert.equal(await frame.count(),contentEnabled?1:0);checks++;
    if(contentEnabled){
      assert.equal(await frame.getAttribute('sandbox'),'');
      const document_=await (await frame.elementHandle()).contentFrame();
      assert.equal(await document_.locator('#rich-result').textContent(),'Hello');
      assert.equal(await page.evaluate(()=>document.body.dataset.injected),undefined);checks++;
    }
    const plain=await evaluate('plainText("\\<b\\>literal\\</b\\>");');
    assert.deepEqual(plain.diagnostic,[]);
    assert.equal(await page.locator('.entry').last().locator('iframe,b').count(),0);checks++;
    if(contentEnabled){assert.equal(await page.locator('.entry').last().locator('.content-text').textContent(),'<b>literal</b>');checks++;}
    await page.locator('#clear').click();
    await value('opened();','33');
    let downloads=0;page.on('download',()=>downloads++);
    await setModule('// module Decoy\nmodule browser::Saved\nint saved()=44;');
    await page.evaluate(()=>editors[current_editor()].focus());
    assert.equal(await page.locator('#editor-files a.active > span').first().textContent(),'Saved.rsc *');checks++;
    await page.keyboard.press('Control+s');
    assert.equal(await page.locator('#editor-files a.active > span').first().textContent(),'Saved.rsc');
    assert.equal(downloads,0);checks++;
    await value('saved();','44');
    await setModule('module browser::Renamed\nint saved()=55;');
    assert.equal(await page.locator('#editor-files a.active > span').first().textContent(),'Renamed.rsc *');checks++;
    const snapshot=await page.evaluate(()=>JSON.parse(localStorage.getItem('betterrascal-workspace')));
    assert.equal(snapshot.files.length,1);
    assert.equal(snapshot.files[0].name,'Saved.rsc');checks++;
    const unsavedDownload=page.waitForEvent('download');
    await page.locator('#save').click();
    await page.locator('#save-form button[type=submit]').click();
    assert.equal((await unsavedDownload).suggestedFilename(),'Renamed.rsc');
    assert.equal(await page.locator('#editor-files a.active > span').first().textContent(),'Renamed.rsc *');checks++;
    await page.reload();await ready();
    assert.equal(await page.locator('#editor-files .tab').count(),1);
    assert.equal(await page.locator('#editor-files a.active > span').first().textContent(),'Saved.rsc');checks++;
    await value('saved();','44');
    assert.deepEqual((await evaluate('import browser::Saved;')).diagnostic,[]);checks++;
    await page.locator('#new').click();
    await setModule('module Other\nint other()=66;');
    await page.keyboard.press('Control+s');
    await page.reload();await ready();
    assert.equal(await page.locator('#editor-files .tab').count(),2);
    assert.equal(await page.locator('#editor-files a.active > span').first().textContent(),'Other.rsc');checks++;
    await value('other();','66');
    // Use the existing tabs and reload control for workspace dependencies.
    await page.locator('#new').click();
    const dependency='module browser::Dependency\nint number()=7;';
    await setModule(dependency);
    const dependencyTab=await page.evaluate(()=>document.querySelector('#editor-files a.active').id);
    await page.locator('#new').click();
    const dependent='module browser::Dependent\nimport browser::Dependency;\nint answer()=number();';
    await setModule(dependent);
    const dependentTab=await page.evaluate(()=>document.querySelector('#editor-files a.active').id);
    await value('answer();','7');
    await value('int workspaceKept=40;','40');
    await value('int() workspaceOld=answer;','int answer();');
    await page.locator(`#${dependencyTab}`).click();
    await setModule(dependency.replace('=7','=9'));
    await page.locator(`#${dependentTab}`).click();
    await value('answer();','9');
    await value('workspaceOld();','7');
    for(const invalid of [
      'module browser::Dependency\nint number()=;',
      'module browser::Dependency\npublic int broken=1/0;\nint number()=0;',
    ]) {
      await page.locator(`#${dependencyTab}`).click();
      await setModule(invalid);
      await page.locator(`#${dependentTab}`).click();
      const failed=await evaluate('workspaceKept+=100;');
      assert.equal(failed.diagnostic.length,1);
      assert.match(failed.diagnostic[0],/workspace:\/\/\/browser\/Dependency\.rsc/);
      assert.equal(await page.locator(`#${dependentTab}`).getAttribute('data-state'),'error');checks++;
      await page.locator(`#${dependencyTab}`).click();
      await setModule(dependency.replace('=7','=9'));
      await page.locator(`#${dependentTab}`).click();
      await value('<answer(),workspaceKept,workspaceOld()>;','<9,40,7>');
    }
    await page.locator('#reload').click();
    await ready();
    assert.deepEqual(await page.locator('.entry').last().locator('.diagnostic').allTextContents(),[]);
    assert.equal(await page.locator(`#${dependentTab}`).getAttribute('data-state'),'loaded');checks++;
    const artifacts=path.join(__dirname,'artifacts');fs.mkdirSync(artifacts,{recursive:true});
    await page.screenshot({path:path.join(artifacts,process.argv.includes('--firefox')?'desktop-firefox.png':'desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>{const r=document.querySelector('#editor-files a.active').getBoundingClientRect();return r.left>=-1 && r.right<=innerWidth+1;});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));checks++;
    await page.waitForFunction(()=>{const r=document.getElementById('userinput').getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight;});checks++;
    await page.screenshot({path:path.join(artifacts,process.argv.includes('--firefox')?'mobile-firefox.png':'mobile.png'),fullPage:true});
    assert.deepEqual(errors,[]);checks++;
    assert.ok(!requests.some(request=>/toplevel-|\.ml$/.test(request)));checks++;
    const unisolated=http.createServer((req,res)=>{
      const route=new URL(req.url,'http://localhost').pathname;
      if(route==='/isolation-worker.js'){res.writeHead(404).end();return;}
      const target=path.join(root,'dist',route==='/'?'index.html':route);
      if(!target.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile()){res.writeHead(404);res.end();return;}
      const type=target.endsWith('.js')?'text/javascript':target.endsWith('.css')?'text/css':target.endsWith('.html')?'text/html':'application/octet-stream';
      res.writeHead(200,{'Content-Type':type});res.end(fs.readFileSync(target));
    });
    await new Promise(resolve=>unisolated.listen(0,'127.0.0.1',resolve));
    try {
      const blocked=await browser.newPage();
      await blocked.goto(`http://127.0.0.1:${unisolated.address().port}`);
      await blocked.waitForFunction(()=>document.getElementById('status').textContent==='Error');
      assert.match(await blocked.locator('#output').textContent(),/ServiceWorker|service worker/i);
      assert.equal(await blocked.locator('#reload').isDisabled(),true);checks++;
      await blocked.close();
    } finally {await new Promise(resolve=>unisolated.close(resolve));}
    const report={checks,browser:await browser.version(),errors,requests,contentEnabled};
    fs.writeFileSync(path.join(artifacts,process.argv.includes('--firefox')?'results-firefox.json':'results.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report,null,2));
  } finally {
    if(browser)await browser.close();
    server.kill();
    await once(server,'exit');
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
