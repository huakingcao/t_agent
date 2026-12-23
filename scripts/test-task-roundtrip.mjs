// Creates a harmless workstation model task through the phone UI. Never navigates the user's desktop.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base=(process.env.TARS_TEST_ENDPOINT||'https://tars-system-product-name.tail83106a.ts.net').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:config.browserExecutable,proxy:{server:'http://127.0.0.1:3099'}});
try {
  const context=await browser.newContext({viewport:{width:430,height:900},isMobile:true,hasTouch:true});
  assert.equal((await context.request.post(base+'/api/login',{headers:{Connection:'keep-alive'},data:{token:config.token}})).status(),200);
  const page=await context.newPage();await page.goto(base+'/#sessions');await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');await page.locator('#new-task').click();
  await page.waitForFunction(()=>document.querySelector('#task-model')?.disabled===false);
  await page.locator('#task-directory').fill(config.roots[0]);
  const prompt='这是专用远程验收任务。仅回复 MOBILE_NETWORK_TASK_OK，不使用工具，不读取或修改文件。';
  await page.locator('#task-prompt').fill(prompt);await page.locator('#task-submit').click();
  await page.locator('#task-open-chat').waitFor({timeout:60000});const id=await page.locator('#task-open-chat').getAttribute('data-thread');
  console.log('Created remote task',id);let retried=false,completed=false;
  for(let index=0;index<100;index++) {
    const response=await context.request.get(base+'/api/codex/thread/'+id,{headers:{Connection:'keep-alive'}});assert.equal(response.status(),200);const data=await response.json();
    if(data.turns?.some(turn=>turn.items?.some(item=>item.type==='agentMessage'&&item.text==='MOBILE_NETWORK_TASK_OK'))){completed=true;break;}
    if(data.turns?.[0]?.status==='failed') {
      if(retried)throw new Error('Model task failed after one safe same-thread retry: '+JSON.stringify(data.turns[0].error));
      // Safe only for this marker-only test: no tools, files or external side effects. Product tasks are not resent automatically.
      assert.equal((await context.request.post(base+'/api/codex/message',{headers:{Connection:'keep-alive'},data:{id,text:prompt,requestId:randomUUID()}})).status(),200);
      retried=true;console.log('Transient model failure: retrying the same marker-only test chat once');
    }
    await page.waitForTimeout(1000);
  }
  assert.ok(completed,'Remote task did not produce a completed response');console.log('Remote model executed and replied on workstation; same-thread retry:',retried);
}finally{await browser.close();}
