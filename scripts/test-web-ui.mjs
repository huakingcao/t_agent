// Uses a paired running workbench; all task creation calls are intercepted.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base=`http://127.0.0.1:${config.port}`;
const browser=await chromium.launch({headless:true,executablePath:config.browserExecutable});
try{
  const context=await browser.newContext({viewport:{width:430,height:900},isMobile:true,hasTouch:true});
  assert.equal((await context.request.post(base+'/api/login',{data:{token:config.token}})).status(),200);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/models?*',route=>route.fulfill({json:{source:'UI test',provider:'fixture',defaultModel:'model-a',defaultEffort:'medium',models:[{id:'model-a',name:'Model A',efforts:['medium'],defaultEffort:'medium'},{id:'model-b',name:'Model B',efforts:['high'],defaultEffort:'high'}]}}));
  let releaseTask;const pending=new Promise(resolve=>releaseTask=resolve);let requested;const arrived=new Promise(resolve=>requested=resolve);
  await page.route('**/api/tasks',async route=>{assert.equal(route.request().method(),'POST');requested();await pending;await route.fulfill({json:{threadId:'fake-ui-task',model:'model-a',effort:'medium'}});});
  await page.goto(base+'/#sessions');await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');await page.locator('#new-task').waitFor();
  const open=async()=>{await page.locator('#new-task').click();await page.waitForFunction(()=>document.querySelector('#task-model')?.disabled===false);};
  const close=async()=>{await page.locator('#close-sheet').click();await page.waitForFunction(()=>document.querySelector('#overlay').hidden);};
  await open();await page.locator('#task-prompt').fill('UI only; intercepted');await page.locator('#task-submit').click();await arrived;await close();await open();releaseTask();await page.waitForTimeout(350);
  assert.equal(await page.locator('#task-result').textContent(),'');assert.equal(await page.locator('#task-submit').isEnabled(),false);assert.equal(await page.locator('#task-check-request').count(),1);await page.route('**/api/tasks/receipt?*',route=>route.fulfill({json:{found:true,result:{threadId:'fake-ui-task'}}}));await page.locator('#task-check-request').click();await page.locator('#task-open-chat').waitFor();await page.evaluate(()=>localStorage.removeItem('tars-agent.workflow-v1'));assert.equal(await page.locator('#task-open-chat').count(),1);
  await page.locator('#task-model').dispatchEvent('pointerdown');await page.locator('.choice-card').waitFor();await page.locator('.choice-card button').filter({hasText:'Model B'}).click();assert.equal(await page.locator('#task-model').inputValue(),'model-b');assert.equal(await page.locator('#task-effort').inputValue(),'high');await close();
  for(let i=0;i<6;i++){await open();await close();}assert.equal(await page.locator('.genie-strip').count(),0);assert.deepEqual(errors,[]);console.log('Web UI passed: delayed task receipt, custom choices, repeated pop transitions, no page errors.');
}finally{await browser.close();}
