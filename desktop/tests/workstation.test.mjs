import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {WorkstationHost} from '../src/workstation.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
async function freePort(){const server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
test('health rejects a stale process with public health but a different workstation identity',async()=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'tars-companion-health-'));
 const server=http.createServer((request,response)=>{
  response.setHeader('Content-Type','application/json');
  if(request.url==='/api/health')response.end('{"ok":true}');
  else{response.statusCode=401;response.end('{"error":"different identity"}')}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const host=new WorkstationHost({root,stateDirectory:state,port:server.address().port});
 try{await host.prepare();await assert.rejects(host.health(),/different identity/)}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.rm(state,{recursive:true,force:true})}
});
test('owned companion daemon keeps pairing identity across actual process crash and rejects arbitrary renderer commands',async()=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'tars-companion-test-'));
 const host=new WorkstationHost({root,stateDirectory:state,port:await freePort()});
 try{
  await host.prepare();await host.configure({directory:state,display:process.platform==='win32'?'windows':':98'});
  const identity=host.pairingKey();assert.equal(identity.length,64);
  await host.start();assert.equal(host.status().phase,'running');
  const receipt=await host.request('GET','api/tasks/receipt?requestId=companion-owned-test-marker');assert.equal(receipt.found,false);
  await assert.rejects(host.request('POST','api/mcp/call',{name:'arbitrary-shell'}),/Unsupported/);
  await assert.rejects(host.configure({directory:os.homedir()}),/停止/);
  const first=host.supervisor.process.pid;host.supervisor.process.kill('SIGKILL');
  const end=Date.now()+15000;while(Date.now()<end){if(host.supervisor.process?.pid!==first&&host.supervisor.phase==='running'){try{if((await host.request('GET','api/health')).ok)break;}catch{}}await new Promise(resolve=>setTimeout(resolve,100));}
  assert.notEqual(host.supervisor.process?.pid,first);assert.equal(host.supervisor.phase,'running');assert.equal(host.pairingKey(),identity);
  assert.equal((await host.request('GET','api/tasks/receipt?requestId=companion-owned-test-marker')).found,false);
  await host.stop();assert.equal(host.status().phase,'stopped');await new Promise(resolve=>setTimeout(resolve,1200));assert.equal(host.supervisor.process,null);
 }finally{await host.stop();await fs.rm(state,{recursive:true,force:true});}
});
test('invalid or damaged companion configuration is preserved, not silently reset',async()=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'tars-companion-corrupt-'));
 try{await fs.writeFile(path.join(state,'workstation.json'),'damaged-original');const host=new WorkstationHost({root,stateDirectory:state});await assert.rejects(host.prepare(),/损坏/);assert.equal(await fs.readFile(path.join(state,'workstation.json'),'utf8'),'damaged-original');}
 finally{await fs.rm(state,{recursive:true,force:true});}
});
test('missing directory permits a corrected task; lost reply survives restart without duplicate dispatch',async()=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'tars-companion-receipt-'));let creates=0;const receipts=new Map();
 const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');res.setHeader('Content-Type','application/json');
  if(url.pathname==='/api/tasks'&&req.method==='POST'){
   const parts=[];for await(const data of req)parts.push(data);const payload=JSON.parse(Buffer.concat(parts));
   if(payload.directory==='missing'){res.statusCode=422;res.end(JSON.stringify({error:'missing directory',taskNotStarted:true}));return;}
   creates++;receipts.set(payload.requestId,{threadId:'owned-test-thread',accepted:true});req.socket.destroy();return;
  }
  if(url.pathname==='/api/tasks/receipt'){const result=receipts.get(url.searchParams.get('requestId'));res.end(JSON.stringify({found:!!result,result:result||null}));return;}
  res.statusCode=404;res.end('{}');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;
 const host=new WorkstationHost({root,stateDirectory:state,port});
 try{
  const payload={directory:'missing',prompt:'owned fixture task',model:'fixture-model',effort:'low'};
  await assert.rejects(host.createTask(payload),/missing directory/);assert.equal(host.pendingTask,null);assert.equal(creates,0);
  await assert.rejects(host.createTask({...payload,directory:state}));assert.equal(creates,1);assert.ok(host.pendingTask);
  await assert.rejects(host.createTask({...payload,directory:state}),/先查询/);assert.equal(creates,1);
  const restarted=new WorkstationHost({root,stateDirectory:state,port});await restarted.prepare();assert.deepEqual(restarted.pendingTask,host.pendingTask);
  assert.equal((await restarted.receiptTask()).result.threadId,'owned-test-thread');assert.equal(restarted.pendingTask,null);assert.equal(creates,1);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await host.stop();await fs.rm(state,{recursive:true,force:true});}
});
