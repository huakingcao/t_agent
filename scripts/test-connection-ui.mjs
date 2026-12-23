import assert from 'node:assert/strict';import {chromium} from 'playwright';import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base=`http://127.0.0.1:${config.port}`;const browser=await chromium.launch({headless:true,executablePath:config.browserExecutable});
try{
  for(const mode of ['codec-failure','history-failure','offline','module-failure','invalid-key']){
    const context=await browser.newContext({viewport:{width:430,height:900},isMobile:true,hasTouch:true});
    if(mode==='codec-failure')await context.addInitScript(()=>{window.VideoDecoder=class{static isConfigSupported(){return Promise.reject(new DOMException('Codec query rejected','NotSupportedError'));}};});
    if(mode==='history-failure'){await context.request.post(base+'/api/login',{data:{token:config.token}});await context.route('**/api/history',route=>route.fulfill({status:500,json:{error:'history unavailable'}}));}
    if(mode==='offline')await context.route('**/api/status',route=>route.abort());
    if(mode==='module-failure')await context.route('**/app.js',route=>route.abort());
    const page=await context.newPage();await page.goto(base+'/');
    if(mode==='invalid-key'){await page.locator('#pair-form').waitFor();await page.locator('#pair-token').fill('wrong-key');await page.locator('#pair-form button').click();await page.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('配对'));assert.equal(await page.locator('#pair-form').count(),1);assert.equal(await page.locator('#pair-form button').isEnabled(),true);}
    if(mode==='codec-failure'){await page.locator('#pair-form').waitFor();assert.equal(await page.locator('#connection-label').textContent(),'需要配对');await page.locator('#pair-token').fill(config.token);await page.locator('#pair-form button').click();await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');assert.ok((await page.locator('#content').textContent()).length>100);await page.reload();await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');assert.equal(await page.locator('#pair-form').count(),0);await page.evaluate(()=>document.querySelector('[data-page=sessions]').click());await page.locator('#refresh-sessions').waitFor();}
    if(mode==='history-failure'){await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');assert.ok((await page.locator('#content').textContent()).length>100);await page.evaluate(()=>document.querySelector('[data-page=tools]').click());await page.locator('#desktop-screen').waitFor();}
    if(mode==='offline'){await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent.includes('连接失败'));assert.equal(await page.locator('#pair-form').count(),0);}
    if(mode==='module-failure'){await page.getByText('工作台未能启动',{exact:true}).waitFor();assert.equal(await page.getByText('重新加载',{exact:true}).count(),1);}
    console.log('Connection UI passed:',mode);await context.close();
  }
}finally{await browser.close();}
