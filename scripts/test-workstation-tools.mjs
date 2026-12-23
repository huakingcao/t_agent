// A read-only existence check through a real workstation Codex task. No GUI,
// credentials, file contents, external tools or deployment services are touched.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base=(process.env.TARS_TEST_ENDPOINT||'https://tars-system-product-name.tail83106a.ts.net').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:config.browserExecutable,proxy:{server:'http://127.0.0.1:3099'}});
try {
 const context=await browser.newContext({viewport:{width:430,height:900},isMobile:true,hasTouch:true});
 assert.equal((await context.request.post(base+'/api/login',{headers:{Connection:'keep-alive'},data:{token:config.token}})).status(),200);
 const page=await context.newPage();await page.goto(base+'/#sessions');await page.waitForFunction(()=>document.querySelector('#connection-label')?.textContent==='开发机在线');await page.locator('#new-task').click();await page.waitForFunction(()=>document.querySelector('#task-model')?.disabled===false);
 const skills=['feishu-chat-to-code','feishu-personal-documents','tars-small-package','tars-device-nodes'];
 const prompt=`这是独立的只读功能验收任务。必须调用一次本机命令工具，用 Python 检查 ${JSON.stringify(config.codexHome+'/skills')} 下这四个目录的 SKILL.md 是否为文件：${JSON.stringify(skills)}。只检查路径存在性，不读取文件内容，不写入文件，不访问网络，不操作桌面，不调用任何飞书、机器人或流水线服务。四个文件都存在时最后仅回复 WORKSTATION_SKILLS_OK；缺失则如实说明。`;
 await page.locator('#task-directory').fill(config.roots[0]);await page.locator('#task-prompt').fill(prompt);await page.locator('#task-submit').click();await page.locator('#task-open-chat').waitFor({timeout:60000});const id=await page.locator('#task-open-chat').getAttribute('data-thread');
 let completed=false,called=false,retried=false;
 for(let index=0;index<120;index++){
  const response=await context.request.get(base+'/api/codex/thread/'+id,{headers:{Connection:'keep-alive'}});assert.equal(response.status(),200);const result=await response.json();
  const items=(result.turns||[]).flatMap(t=>t.items||[]);called ||= items.some(item=>['commandExecution','mcpToolCall','dynamicToolCall','toolCall'].includes(item.type));
  if(items.some(item=>item.type==='agentMessage'&&item.text==='WORKSTATION_SKILLS_OK')){completed=true;break;}
  if(result.turns?.[0]?.status==='failed'){
   if(retried)throw new Error('Workstation tool check failed');retried=true;
   assert.equal((await context.request.post(base+'/api/codex/message',{headers:{Connection:'keep-alive'},data:{id,text:prompt,requestId:randomUUID()}})).status(),200);
  }
  await page.waitForTimeout(1000);
 }
 assert.ok(completed,'Workstation skill existence check did not finish');assert.ok(called,'Model text alone does not verify local command execution');
 console.log('Workstation command execution and all four local skill files verified. External connector authentication and real deployment were not exercised.');
}finally{await browser.close();}
