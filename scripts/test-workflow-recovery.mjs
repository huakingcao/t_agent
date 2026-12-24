// Task receipts are injected; these tests never create tasks or navigate a desktop.
import assert from 'node:assert/strict';import {chromium} from 'playwright';import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base=`http://127.0.0.1:${config.port}`,browser=await chromium.launch({headless:true,executablePath:config.browserExecutable});
try {
 for(const mode of ['accepted','pending','not-received','rejected','release-edited']) {
  const context=await browser.newContext({viewport:{width:430,height:900},isMobile:true,hasTouch:true});await context.request.post(base+'/api/login',{data:{token:config.token}});
  const page=await context.newPage();let posts=0;await page.route('**/api/tasks',route=>{posts++;return mode==='rejected'?route.fulfill({status:422,json:{error:'工作目录不存在',taskNotStarted:true}}):route.abort();});
  await page.route('**/api/tasks/release',route=>route.fulfill({json:{released:true}}));
  await page.route('**/api/tasks/receipt?*',route=>route.fulfill({json:mode==='accepted'?{found:true,result:{threadId:'recovered-chat-123'}}:mode==='pending'?{found:true,phase:'creating'}:{found:false}}));
  await page.goto(base+'/#sessions');await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');await page.locator('#new-task').click();await page.waitForFunction(()=>document.querySelector('#task-model')?.disabled===false);await page.locator('#task-prompt').fill('Persistent marker draft 🧩');
  await page.locator('#task-submit').click();
  if(mode==='rejected'){
    await page.waitForFunction(()=>document.querySelector('#task-result')?.textContent.includes('任务未创建'));
    assert.equal(await page.evaluate(()=>!!JSON.parse(localStorage.getItem('tars-agent.workflow-v1')).pending),false);
    await page.locator('#task-prompt').fill('Corrected task');await page.route('**/api/tasks',route=>{posts++;assert.equal(route.request().postDataJSON().prompt,'Corrected task');return route.fulfill({json:{threadId:'corrected-task'}});});
    await page.locator('#task-submit').click();await page.locator('#task-open-chat').waitFor();assert.equal(posts,2);console.log('Workflow recovery passed:',mode);await context.close();continue;
  }
  await page.locator('#task-check-request').waitFor();assert.equal(posts,1);
  const original=await page.evaluate(()=>JSON.parse(localStorage.getItem('tars-agent.workflow-v1')).pending.requestId);await page.reload();await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');await page.locator('#new-task').click();await page.locator('#task-check-request').waitFor();assert.equal(await page.locator('#task-prompt').inputValue(),'Persistent marker draft 🧩');assert.equal(await page.locator('#task-submit').isDisabled(),true);
  if(mode==='release-edited'){
    await page.locator('#task-prompt').fill('New edited task');await page.getByRole('button',{name:'解除失败请求并保留草稿'}).click();
    await page.waitForFunction(()=>document.querySelector('#task-recovery')?.textContent.includes('旧请求已解除'));
    await page.route('**/api/tasks',route=>{posts++;const data=route.request().postDataJSON();assert.notEqual(data.requestId,original);assert.equal(data.prompt,'New edited task');return route.fulfill({json:{threadId:'new-after-release'}});});
    await page.locator('#task-submit').click();await page.locator('#task-open-chat').waitFor();assert.equal(posts,2);console.log('Workflow recovery passed:',mode);await context.close();continue;
  }
  await page.locator('#task-check-request').click();
  if(mode==='accepted'){await page.locator('#task-open-chat').waitFor();assert.equal(await page.locator('#task-open-chat').getAttribute('data-thread'),'recovered-chat-123');assert.equal(posts,1);}
  if(mode==='pending'){await page.waitForFunction(()=>document.querySelector('#task-recovery')?.textContent.includes('结果仍待确认'));assert.equal(await page.locator('#task-submit').isDisabled(),true);assert.equal(posts,1);}
  if(mode==='not-received'){await page.waitForFunction(()=>!document.querySelector('#task-submit').disabled);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tars-agent.workflow-v1')).draft.prompt),'Persistent marker draft 🧩');await page.route('**/api/tasks',route=>{posts++;assert.equal(route.request().postDataJSON().requestId,original);return route.fulfill({json:{threadId:'retry-chat-123'}});});await page.locator('#task-submit').click();await page.locator('#task-open-chat').waitFor();assert.equal(posts,2);}
  console.log('Workflow recovery passed:',mode);await context.close();
 }
}finally{await browser.close();}
