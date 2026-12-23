// Background, read-only task. Verify adding a phone message to a running
// workstation chat without navigating the desktop or starting another backend.
import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';import {chromium} from 'playwright';import {loadConfig} from '../src/config.mjs';
const config=await loadConfig(),base=(process.env.TARS_TEST_ENDPOINT||'https://tars-system-product-name.tail83106a.ts.net').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:config.browserExecutable,proxy:{server:'http://127.0.0.1:3099'}});
try{
 const context=await browser.newContext();assert.equal((await context.request.post(base+'/api/login',{headers:{Connection:'keep-alive'},data:{token:config.token}})).status(),200);
 const created=await context.request.post(base+'/api/tasks',{headers:{Connection:'keep-alive'},data:{directory:config.roots[0],requestId:randomUUID(),prompt:'只读会话追加验收：调用本机命令 python3 -c "import time; time.sleep(6); print(\'ACTIVE_READY\')"，不读取文件、不写入文件、不访问网络、不操作桌面。等待期间可能收到追加消息；按追加消息完成任务。没有追加时只回复 ACTIVE_READY。'}});assert.equal(created.status(),200);const id=(await created.json()).threadId;assert.ok(id);
 let active=false;
 for(let n=0;n<60;n++){const data=await (await context.request.get(base+'/api/codex/thread/'+id,{headers:{Connection:'keep-alive'}})).json();if(data.turns?.some(t=>['inProgress','in_progress','running'].includes(t.status))||data.thread?.status?.type==='active'){active=true;break;}await new Promise(r=>setTimeout(r,500));}
 assert.ok(active,'Did not observe an active workstation chat');
 const appended=await context.request.post(base+'/api/codex/message',{headers:{Connection:'keep-alive'},data:{id,text:'这是手机在同一正在执行的会话中的追加。不要新建聊天，不读写文件，不访问外部服务。结束当前只读等待后最后仅回复 ACTIVE_APPEND_OK。',requestId:randomUUID()}});assert.equal(appended.status(),200);
 let done=false;
 for(let n=0;n<120;n++){const data=await (await context.request.get(base+'/api/codex/thread/'+id,{headers:{Connection:'keep-alive'}})).json();assert.equal(data.thread.id,id);if(data.turns?.some(t=>t.items?.some(item=>item.type==='agentMessage'&&item.text==='ACTIVE_APPEND_OK'))){done=true;break;}await new Promise(r=>setTimeout(r,1000));}
 assert.ok(done,'Message was not completed in the original active chat');console.log('Phone append accepted while workstation chat was active; completed in the same chat without closing the desktop.');
}finally{await browser.close();}
