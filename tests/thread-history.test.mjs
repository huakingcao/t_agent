import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {CodexApp} from '../src/codex-app.mjs';
import {ThreadHistory,mobileHistory} from '../src/thread-history.mjs';
const run=promisify(execFile),id='oversize-thread-123';
async function fixture(t){
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'tars-long-history-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));
  const file=path.join(home,'rollout.jsonl'),db=path.join(home,'state_5.sqlite');
  await run(process.platform==='win32'?'python':'python3',['-c',`import sqlite3,sys
c=sqlite3.connect(sys.argv[1]);c.execute('create table threads(id text,title text,cwd text,rollout_path text,updated_at integer)');c.execute('insert into threads values(?,?,?,?,?)',(sys.argv[3],'Long original work',sys.argv[4],sys.argv[2],1));c.commit()`,db,file,id,home]);
  return {home,file,config:{codexHome:home,state:home}};
}
const event=text=>JSON.stringify({type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text}]}})+'\n';
test('oversized App Tools page retries one turn without outputs and preserves its cursor',async()=>{
  const app=new CodexApp({},{}),calls=[];
  app.call=async(tool,args)=>{calls.push(args);if(args.turnLimit===3)throw new Error('Tool response exceeds the size limit. A single oversized turn cannot be returned by this tool.');return {thread:{id,kind:'codex'},turns:[{items:[{type:'agentMessage',text:'REAL_MESSAGE'}]}],page:{nextCursor:'older'}};};
  const result=await app.read(id,'same-cursor');assert.equal(result.turns[0].items[0].text,'REAL_MESSAGE');assert.equal(result.page.nextCursor,'older');
  assert.deepEqual(calls.map(x=>[x.turnLimit,x.includeOutputs,x.cursor]),[[3,false,'same-cursor'],[1,false,'same-cursor']]);
});
test('mobile projection keeps conversation and removes reasoning and internal tool payloads',()=>{
  const result=mobileHistory({thread:{id,kind:'codex',preview:'private'.repeat(100000)},turns:[{items:[{type:'reasoning',text:'internal'},{type:'mcpToolCall',arguments:'raw secret payload'},{type:'userMessage',content:[{text:'用户'.repeat(10000)}]},{type:'agentMessage',text:'answer'}]}],page:{nextCursor:'next'}});
  assert.equal(result.turns[0].items.length,3);assert.match(result.turns[0].items[1].text,/完整内容/);assert.ok(Buffer.byteLength(JSON.stringify(result))<12000);assert.ok(!JSON.stringify(result).includes('internal'));assert.ok(!JSON.stringify(result).includes('raw secret payload'));assert.equal(result.page.nextCursor,'next');
});
test('single unreturnable turn uses bounded read-only pages and survives giant and damaged records',async t=>{
  const {config,file}=await fixture(t),content=event('OLDEST_REAL_MESSAGE')+JSON.stringify({type:'response_item',payload:{type:'function_call_output',output:'X'.repeat(3*1024*1024)}})+'\n'+'broken JSON\n'+JSON.stringify({type:'response_item',payload:{type:'message',role:'assistant',content:{text:'CORRUPT_RECORD'}}})+'\n'+Array.from({length:90},(_,i)=>event('实际记录-'+i+'：'+'长'.repeat(2200))).join('');await fs.writeFile(file,content);
  const app=new CodexApp(config,{});let calls=0;app.call=async()=>{calls++;throw new Error('A single oversized turn cannot be returned by this tool.');};
  let cursor,found=false,pages=0;
  do{const result=await app.read(id,cursor);assert.equal(result.thread.id,id);assert.equal(result.historySource,'local-read-only');assert.ok(Buffer.byteLength(JSON.stringify(result))<192*1024);found||=JSON.stringify(result).includes('OLDEST_REAL_MESSAGE');cursor=result.page.nextCursor;pages++;assert.ok(pages<10);}while(cursor);
  assert.ok(found);assert.ok(pages>=3);assert.equal(calls,2);assert.equal(await fs.readFile(file,'utf8'),content);
});
test('official ordinal fallback does not restart at latest or accept another chat cursor',async t=>{
  const {config,file}=await fixture(t);await fs.writeFile(file,event('OLDER')+event('ANCHOR')+event('LATEST'));
  const history=new ThreadHistory(config),cursor=JSON.stringify({requestedThreadId:id,rolloutOrdinal:1,includeAnchor:false,scope:{kind:'turns'}});
  const result=await history.read(id,cursor);assert.ok(JSON.stringify(result).includes('OLDER'));assert.ok(!JSON.stringify(result).includes('LATEST'));assert.ok(!JSON.stringify(result).includes('ANCHOR'));
  const foreign='local-history:'+Buffer.from(JSON.stringify({threadId:'other-thread',before:1})).toString('base64url');await assert.rejects(history.read(id,foreign),/不属于/);
  await assert.rejects(history.read(id,'local-history:broken'),/无效/);
});
test('history index refreshes appended records, skips incomplete writes, rejects escaped source',async t=>{
  const {config,file,home}=await fixture(t);const history=new ThreadHistory(config);await fs.writeFile(file,event('FIRST'));
  assert.ok(JSON.stringify(await history.read(id)).includes('FIRST'));await fs.appendFile(file,event('APPENDED')+'{"incomplete":');assert.ok(JSON.stringify(await history.read(id)).includes('APPENDED'));
  const outside=await fs.mkdtemp(path.join(os.tmpdir(),'tars-outside-history-'));t.after(()=>fs.rm(outside,{recursive:true,force:true}));const target=path.join(outside,'secret.jsonl');await fs.writeFile(target,event('OUTSIDE'));await fs.rm(file);await fs.symlink(target,file);
  await assert.rejects(history.read(id),/不在本机/);assert.ok(await fs.stat(path.join(home,'state_5.sqlite')));
});
test('transport outages do not trigger a local fallback or resend operations',async()=>{
  const app=new CodexApp({},{});let calls=0;app.call=async()=>{calls++;throw new Error('桌面 Codex 连接已断开');};app.history.read=async()=>{throw new Error('must not fallback');};await assert.rejects(app.read(id),/断开/);assert.equal(calls,1);
});
test('terminal pages omit a null cursor rather than presenting a fake older-page action',()=>{
  const result=mobileHistory({thread:{id,kind:'codex'},turns:[],page:{nextCursor:null,hasMore:false}});
  assert.ok(!Object.hasOwn(result.page,'nextCursor'));assert.equal(result.page.hasMore,false);
});
test('a response for a different chat is rejected rather than displayed under the selected chat',async()=>{
  const app=new CodexApp({},{});app.call=async()=>({thread:{id:'another-thread'},turns:[]});await assert.rejects(app.read(id),/目标不一致/);
});

test('malformed optional message content cannot crash a valid mobile history page',()=>{
  const result=mobileHistory({thread:{id,title:123},turns:[null,{items:[null,{type:'userMessage',content:{text:'invalid'}},{type:'agentMessage',content:[null,{text:'GOOD_MESSAGE'}]}]}]});
  assert.equal(result.turns[0].items[1].text,'GOOD_MESSAGE');
  assert.throws(()=>mobileHistory({turns:{invalid:true}}),/结构无效/);
});
