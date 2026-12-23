// Browser-only recovery fault injection; never restarts real services or interacts with a desktop.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base=`http://127.0.0.1:${config.port}`;
const browser=await chromium.launch({headless:true,executablePath:config.browserExecutable});
try {
  for(const mode of ['healthy-main','unhealthy-main','missing-controller','first-pair']) {
    const context=await browser.newContext({viewport:{width:430,height:900},isMobile:true,hasTouch:true});
    let restarts=0,statusChecks=0,loginAttempts=0;
    if(mode!=='first-pair')await context.request.post(base+'/api/login',{data:{token:config.token}});
    await context.route('**/control/api/status',route=>{statusChecks++;return mode==='missing-controller'?route.abort():route.fulfill({json:{ok:mode==='healthy-main',recovering:false,cooldownMs:0}});});
    await context.route('**/control/api/restart',route=>{restarts++;const data=route.request().postDataJSON();assert.ok(['manual','auto'].includes(data.reason));assert.match(data.requestId,/^[\w-]{16,80}$/);return route.fulfill({json:{status:'restarted'}});});
    if(mode==='first-pair')await context.route('**/api/login',route=>++loginAttempts===1?route.fulfill({status:503,json:{error:'Injected main outage'}}):route.continue());
    else await context.route(base+'/api/status',route=>mode==='unhealthy-main'&&restarts?route.continue():route.abort());
    const page=await context.newPage();await page.goto(base+'/');
    if(mode==='first-pair'){await page.locator('#pair-form').waitFor();await page.locator('#pair-token').fill(config.token);await page.locator('#pair-form button').click();await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线',{},{timeout:20000});assert.equal(loginAttempts,2);assert.equal(restarts,1);}
    else {await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent.includes('连接失败'));await page.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('独立恢复服务')||document.querySelector('#connection-label')?.textContent==='开发机在线',{}, {timeout:20000}).catch(error=>{if(mode!=='healthy-main')throw error;});assert.ok(statusChecks>0);assert.equal(restarts,mode==='unhealthy-main'?1:0);}
    console.log('Recovery UI passed:',mode);await context.close();
  }
}finally{await browser.close();}
