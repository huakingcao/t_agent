import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createUnattendedGateway,userRoute} from '../src/unattended-gateway.mjs';
const token='a'.repeat(64);
async function fixture(state){
 const events=[];const remote={open:async input=>{events.push(input);return {threadId:input.id,lease:'system-lease',password:'private'}},cancel(){},text:async()=>({threadId:'desktop',ok:true}),close(){}};
 const app=await createUnattendedGateway({token,state,remote,probeUser:async()=>false});await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 return {...app,url:'http://127.0.0.1:'+app.server.address().port,events};
}
test('before login gateway pairs durably and exposes only system desktop, never privileged tools',async()=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'system-desktop-'));let app;
 try{
  app=await fixture(state);
  assert.equal((await fetch(app.url+'/api/remote/open',{method:'POST',body:'{}'})).status,401);
  const paired=await fetch(app.url+'/api/login',{method:'POST',body:JSON.stringify({token})});assert.equal(paired.status,200);
  const cookie=paired.headers.get('set-cookie').split(';')[0];
  const headers={Cookie:cookie};
  const response=await fetch(app.url+'/api/remote/open',{method:'POST',headers,body:JSON.stringify({id:'desktop',controllerId:'owned-controller-12345',seq:1})});
  assert.equal(response.status,200);assert.equal((await response.json()).executionOwner,'system');
  for(const route of ['/api/mcp/call','/api/unknown','/api/files','/api/tasks']){
   const response=await fetch(app.url+route,{method:route==='/api/files'?'GET':'POST',headers,body:route==='/api/files'?undefined:'{}'});
   assert.ok([403,503].includes(response.status));
  }
  assert.equal((await fetch(app.url+'/api/remote/media?lease=system-lease',{headers})).status,200);
  assert.equal((await fetch(app.url+'/api/remote/open',{method:'POST',headers,body:JSON.stringify({id:'chat',controllerId:'owned-controller-12345',seq:2})})).status,503);
  await app.close();app=await fixture(state);
  assert.equal((await fetch(app.url+'/api/status',{headers})).status,200);
  assert.equal((await fetch(app.url+'/api/logout',{method:'POST',headers})).status,200);
  assert.equal((await fetch(app.url+'/api/status',{headers})).status,401);
 }finally{await app?.close();await fs.rm(state,{recursive:true,force:true})}
});
test('system routing boundary never includes shell, MCP or arbitrary paths',()=>{
 assert.equal(userRoute('POST','/api/tasks'),true);
 assert.equal(userRoute('GET','/api/codex/thread/my-chat'),true);
 for(const route of ['/api/mcp/call','/api/shell','/api/tasks/../../shell','/control/api/restart'])assert.equal(userRoute('POST',route),false);
});
