import test from 'node:test';
import net from 'node:net';
import {WebSocket} from 'ws';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { Files } from '../src/files.mjs';
import { History } from '../src/history.mjs';
import { CoreTools } from '../src/tools.mjs';
import { createApp } from '../src/server.mjs';
import { HappyBridge } from '../src/happy.mjs';
const run=promisify(execFile);
async function fixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'happy-core-test-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const workspace=path.join(root,'work'),state=path.join(root,'.state'),home=path.join(root,'.codex');
  for(const p of [workspace,state,home])await fs.mkdir(p,{recursive:true});
  return {root,workspace,config:{roots:[workspace],state,codexHome:home,happyHome:path.join(state,'happy'),token:'c'.repeat(64),browserExecutable:'/usr/bin/google-chrome',desktopDisplay:null}};
}
test('previews reject traversal, secret names and symlink escapes',async t=>{
  const {root,workspace,config}=await fixture(t);const files=new Files(config);
  await fs.writeFile(path.join(workspace,'readme.md'),'hello');
  assert.equal((await files.preview(path.join(workspace,'readme.md'))).data.toString(),'hello');
  const outside=path.join(root,'outside');await fs.mkdir(outside);await fs.writeFile(path.join(outside,'private.txt'),'private');await fs.symlink(outside,path.join(workspace,'escape'),'junction');
  await assert.rejects(files.preview(path.join(workspace,'escape','private.txt')),/超出/);
  await fs.writeFile(path.join(workspace,'.env'),'secret');await assert.rejects(files.preview(path.join(workspace,'.env')),/私有/);
  await assert.rejects(files.preview(path.join(workspace,'..','outside','private.txt')),/超出/);
  assert.deepEqual((await files.list(workspace)).map(x=>x.name),['readme.md']);
});
test('history keeps desktop pin/archive metadata and never changes source records',async t=>{
  const {config}=await fixture(t);const rollout=path.join(config.codexHome,'record.jsonl');
  const content=JSON.stringify({type:'response_item',timestamp:'2026-12-22',payload:{type:'message',role:'user',content:[{type:'input_text',text:'a < b'}]}})+'\n';
  await fs.writeFile(rollout,content);
  await run(process.platform==='win32'?'python':'python3',['-c',`import sqlite3,sys
c=sqlite3.connect(sys.argv[1]);c.execute('CREATE TABLE threads (id TEXT,title TEXT,cwd TEXT,updated_at INTEGER,archived INTEGER,is_pinned INTEGER,rollout_path TEXT)');c.execute('INSERT INTO threads VALUES (?,?,?,?,?,?,?)',('thread-id-123','old work','/work',1,1,1,sys.argv[2]));c.commit()`,path.join(config.codexHome,'state_5.sqlite'),rollout]);
  const history=new History(config);const list=await history.read();assert.equal(list[0].is_pinned,1);assert.equal(list[0].archived,1);
  const item=await history.read('thread-id-123');assert.equal(item.messages[0].text,'a < b');assert.equal(await fs.readFile(rollout,'utf8'),content);
});
test('agent write requests wait for one approval, rejection never calls the executor',async t=>{
  const {config}=await fixture(t);let calls=0;
  const browser={call:async()=>{calls++;return {ok:true};}};
  const tools=new CoreTools(config,null,browser,null,()=>({}));t.after(()=>tools.close());
  const first=tools.call('browser_click',{tab:0,role:'button',name:'Go'});await new Promise(r=>setImmediate(r));
  assert.equal(calls,0);const id=tools.approvals()[0].id;tools.decide(id,false);await assert.rejects(first,/拒绝/);assert.equal(calls,0);
  const second=tools.call('browser_click',{tab:0,role:'button',name:'Go'});await new Promise(r=>setImmediate(r));
  const next=tools.approvals()[0].id;tools.decide(next,true);await second;assert.equal(calls,1);assert.throws(()=>tools.decide(next,true),/不存在/);
});
test('API requires pairing, blocks cross-site calls and does not cache private data',async t=>{
  const {workspace,config}=await fixture(t);await fs.writeFile(path.join(workspace,'test.txt'),'hello');
  const app=await createApp(config);await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());
  const base='http://127.0.0.1:'+app.server.address().port;
  assert.equal((await fetch(base+'/api/history')).status,401);
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:config.token})});assert.equal(login.status,200);assert.match(login.headers.get('set-cookie'),/Max-Age=2592000/);
  const cookie=login.headers.get('set-cookie').split(';')[0];assert.match(cookie,/happy_core=/);
  const response=await fetch(base+'/api/files?path='+encodeURIComponent(workspace),{headers:{Cookie:cookie}});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal((await response.json())[0].name,'test.txt');
  assert.equal((await fetch(base+'/api/tasks',{method:'POST',headers:{Cookie:cookie,Origin:'https://evil.example'},body:'{}'})).status,403);
  assert.equal((await fetch(base+'/api/mcp/call',{method:'POST',headers:{Cookie:cookie},body:'{}'})).status,403);
  assert.equal((await fetch(base+'/api/resume',{method:'POST',headers:{Cookie:cookie},body:'{}'})).status,400);
});
test('disconnected Happy rejects new tasks without poisoning the request ledger',async t=>{
  const {workspace,config}=await fixture(t);
  const happy=new HappyBridge(config,new Files(config));
  const requestId='disconnected-request-123';
  await assert.rejects(happy.create(workspace,'connection test',requestId),/尚未连接/);
  await assert.rejects(fs.access(path.join(config.state,'requests',requestId+'.json')), {code:'ENOENT'});
});
test('browser pairing survives restart, stores only hashes and logout revokes access',async t=>{
  const {config}=await fixture(t);
  let app=await createApp(config);
  const listen=async()=>{await new Promise(r=>app.server.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+app.server.address().port;};
  let base=await listen();t.after(()=>app.close());
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:config.token})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const saved=await fs.readFile(path.join(config.state,'browser-sessions.json'),'utf8');
  assert.equal(saved.includes(cookie.split('=')[1]),false);
  await app.close();app=await createApp(config);base=await listen();
  assert.equal((await fetch(base+'/api/approvals',{headers:{Cookie:cookie}})).status,200);
  assert.equal((await fetch(base+'/api/logout',{method:'POST',headers:{Cookie:cookie}})).status,200);
  assert.equal((await fetch(base+'/api/approvals',{headers:{Cookie:cookie}})).status,401);
});

test('RFB tunnel requires pairing and origin and revokes live access on logout',async t=>{
  const {config}=await fixture(t);const tcp=net.createServer(socket=>socket.on('data',data=>socket.write(data)));await new Promise(r=>tcp.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>tcp.close(r)));
  const app=await createApp(config);await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());const base='http://127.0.0.1:'+app.server.address().port;
  app.remote.port=tcp.address().port;app.remote.lease={id:'B',key:'test-lease',expiry:Date.now()+60000,sockets:new Set()};
  const rejected=()=>new Promise(resolve=>{const socket=new WebSocket(base.replace('http:','ws:')+'/api/remote/socket?lease=test-lease',{origin:base});socket.on('error',()=>resolve());socket.on('open',()=>{socket.close();resolve('unexpected');});});assert.equal(await rejected(),undefined);
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:config.token})});const cookie=login.headers.get('set-cookie').split(';')[0];
  const socket=new WebSocket(base.replace('http:','ws:')+'/api/remote/socket?lease=test-lease',{origin:base,headers:{Cookie:cookie}});await once(socket,'open');const echoed=once(socket,'message');socket.send(Buffer.from('binary'));assert.equal((await echoed)[0].toString(),'binary');
  await fetch(base+'/api/logout',{method:'POST',headers:{Cookie:cookie},body:'{}'});const closed=once(socket,'close');socket.send(Buffer.from('revoked'));assert.equal((await closed)[0],1008);
});

test('delivery hold blocks APK download while acceptance is incomplete',async t=>{const {config}=await fixture(t);await fs.writeFile(path.join(config.state,'delivery-hold'),'');const app=await createApp(config);await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());const r=await fetch('http://127.0.0.1:'+app.server.address().port+'/downloads/Tars-Agent.apk');assert.equal(r.status,503);assert.match((await r.json()).error,/验收/);});

test('valid mobile pairings do not consume the invalid-key rate limit or remain locked out',async t=>{
 const {config}=await fixture(t),app=await createApp(config);await new Promise(r=>app.server.listen(0,'127.0.0.1',r));t.after(()=>app.close());
 const base='http://127.0.0.1:'+app.server.address().port,login=token=>fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
 for(let i=0;i<12;i++)assert.equal((await login(config.token)).status,200);
 for(let i=0;i<10;i++)assert.equal((await login('invalid')).status,401);
 assert.equal((await login('invalid')).status,429);
 assert.equal((await login(config.token)).status,200);
 assert.equal((await login('invalid')).status,401);
 assert.equal((await login('好'.repeat(64))).status,401);
 assert.equal((await login(['invalid'])).status,401);
});
