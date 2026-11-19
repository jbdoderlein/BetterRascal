'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {chromium}=require('playwright');
async function main(){
 const root=path.resolve(__dirname,'..');
 const server=spawn('python3',[path.join(root,'scripts/serve.py'),'--port','0']);
 const base=await new Promise((resolve,reject)=>{let output='';server.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match)resolve(match[0]);});server.on('error',reject);server.on('exit',code=>reject(Error(`Server exited ${code}`)));});
 server.stderr.resume();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));page.context().on('request',request=>requests.push(new URL(request.url()).pathname));
  assert.ok(JSON.parse(fs.readFileSync(path.join(root,'dist/libraries.json'))).some(pack=>pack.name==='salix'),'Build dist/ with --library /path/to/dist/libraries/salix before this check.');
  await page.goto(base);
  const ready=()=>page.waitForFunction(()=>document.getElementById('status').textContent==='Ready',{},{timeout:60000});await ready();
  const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/counter-source.json')));
  let tab,original;
  for(const module of fixture.modules){
   await page.locator('#new').click();
   await page.evaluate(code=>window.editors[window.current_editor()].setValue(code),module.code);
   if(module.code.includes('module salix::demo::basic::Counter\n')){
    tab=await page.evaluate(()=>document.querySelector('#editor-files a.active').id);original=module.code;
   }
  }
  await page.locator(`#${tab}`).click();
  async function evaluate(code){await page.locator('#userinput').fill(code);await page.locator('#userinput').press('Control+Enter');await ready();return page.locator('.entry').last();}
  let entry=await evaluate('counterWebApp();');assert.deepEqual(await entry.locator('.diagnostic').allTextContents(),[]);
  const frame=()=>page.frameLocator('.interactive-content iframe');
  try { await frame().locator('span').filter({hasText:/^0$/}).waitFor({timeout:30000}); }
  catch(error) { console.error({errors,requests,output:await page.locator('#output').textContent()}); throw error; }
  assert.equal(await frame().locator('script[src]').first().getAttribute('src'),base+'/libraries/salix/assets/salix/salix.js');
  await frame().locator('button').first().evaluate(node=>{for(let i=0;i<10;i++)node.click();});
  await frame().locator('span').filter({hasText:/^10$/}).waitFor({timeout:30000});
  await frame().locator('button').last().evaluate(node=>{for(let i=0;i<3;i++)node.click();});
  await frame().locator('span').filter({hasText:/^7$/}).waitFor({timeout:30000});
  await evaluate('int preserved=123;');assert.equal(await frame().locator('span').textContent(),'7');
  const updated=original.replace('My first counter app in Rascal','Reloaded Counter');
  await page.evaluate(code=>window.editors[window.current_editor()].setValue(code),updated);
  entry=await evaluate('preserved;');assert.equal(await entry.locator('.value').textContent(),'123');
  await page.waitForFunction(()=>!document.querySelector('.interactive-content iframe'));
  await evaluate('counterWebApp();');await frame().locator('span').filter({hasText:/^0$/}).waitFor({timeout:30000});
  assert.equal(await frame().locator('h2').textContent(),'Reloaded Counter');
  await page.evaluate(code=>window.editors[window.current_editor()].setValue(code),updated+'\nint broken=1/0;');
  entry=await evaluate('preserved+=100;');assert.match((await entry.locator('.diagnostic').allTextContents()).join('\n'),/ArithmeticException/);
  await frame().locator('button').first().click();assert.equal(await frame().locator('span').textContent(),'0');
  await page.evaluate(code=>window.editors[window.current_editor()].setValue(code),updated);
  entry=await evaluate('preserved;');assert.equal(await entry.locator('.value').textContent(),'123');
  await frame().locator('button').first().click();await frame().locator('span').filter({hasText:/^1$/}).waitFor({timeout:30000});
  const artifacts=path.join(__dirname,'artifacts');fs.mkdirSync(artifacts,{recursive:true});
  await page.screenshot({path:path.join(artifacts,'interactive-counter.png'),fullPage:true});
  await page.getByRole('button',{name:'Close application',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('.interactive-content iframe'));
  await evaluate('counterWebApp();');await frame().locator('span').filter({hasText:/^0$/}).waitFor({timeout:30000});
  await page.locator('#settings').click();await page.locator('#reset').click();await ready();assert.equal(await page.locator('.interactive-content iframe').count(),0);
  assert.ok(!requests.some(p=>p.startsWith('/salix/')||p.startsWith('/root/')));assert.deepEqual(errors,[]);
  const report={checks:16,browser:await browser.version(),errors,counter:'0 -> 10 -> 7',reload:'disposed on success; preserved and paused on failure',requests};
  fs.writeFileSync(path.join(artifacts,'preview-results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
 }finally{if(browser)await browser.close();server.kill();await once(server,'exit');}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
