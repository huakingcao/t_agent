import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import http from 'node:http';
import {NetworkCore} from '../src/network.mjs';
import {execFileSync} from 'node:child_process';
test('private bundled core owns a distinct socket and state, not system daemon',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'tars-network-poc-'));let options;
 const core=new NetworkCore({binary:process.execPath,stateDirectory:root,platform:'linux',supervisorFactory:value=>(options=value,{stop:async()=>{}})});
 try{await core.prepare({userspace:true});assert.equal(options.executable,process.execPath);assert.equal(options.args.includes('--tun=userspace-networking'),true);assert.equal(core.socket,path.join(root,'tailscaled.sock'));assert.equal(options.args.some(value=>value.includes('/var/run/tailscale')),false);
  assert.ok(options.args.includes('--statedir='+root));assert.equal(options.env.TS_LOGS_DIR,path.join(root,'logs'));assert.equal(options.env.TS_NO_LOGS_NO_SUPPORT,'true');
 }finally{await core.stop();await fs.rm(root,{recursive:true,force:true});}
});
test('bounded local API uses only known product endpoints',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'tars-network-api-'));const core=new NetworkCore({binary:process.execPath,stateDirectory:root});
 if(process.platform==='win32')core.bridgeRequest=async request=>{assert.equal(request.endpoint,'status');return {BackendState:'NeedsLogin'}};
 const server=http.createServer((request,response)=>{assert.equal(request.url,'/localapi/v0/status');response.setHeader('Content-Type','application/json');response.end('{"BackendState":"NeedsLogin"}');});
 try{await new Promise(resolve=>server.listen(core.socket,resolve));assert.equal((await core.status()).BackendState,'NeedsLogin');assert.throws(()=>core.request('GET','arbitrary-command'));}finally{await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true});}
});
test('concurrent prepare owns one process configuration and preserves its routing mode',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'tars-network-idempotent-'));let count=0;
 const core=new NetworkCore({binary:process.execPath,stateDirectory:root,supervisorFactory:()=>{count++;return {stop:async()=>{}};}});
 try{const result=await Promise.all(Array.from({length:10},()=>core.prepare({userspace:true})));assert.equal(count,1);assert.ok(result.every(value=>value===result[0]));assert.throws(()=>core.prepare({userspace:false}));
  if(process.platform==='win32'){
   const acl=execFileSync('icacls.exe',[root],{encoding:'utf8'});assert.ok(!acl.includes('(I)'),'Private identity directory must not inherit broad access');
   const sid=execFileSync('whoami.exe',['/user','/fo','csv','/nh'],{encoding:'utf8'}).match(/S-1-5-[\d-]+/)[0];
   const owner=execFileSync('whoami.exe',[],{encoding:'utf8'}).trim().split('\\').pop();assert.ok(acl.toLowerCase().includes(owner.toLowerCase()),'Owner must retain directory access');
  }else assert.equal((await fs.stat(root)).mode&0o777,0o700);
 }finally{await core.stop();await fs.rm(root,{recursive:true,force:true});}
});
test('Windows profiles have distinct private pipes',()=>{
 const a=new NetworkCore({binary:'C:\\core.exe',stateDirectory:'C:\\Users\\A\\Tars',platform:'win32'});
 const b=new NetworkCore({binary:'C:\\core.exe',stateDirectory:'C:\\Users\\B\\Tars',platform:'win32'});
 assert.notEqual(a.socket,b.socket);assert.ok(a.socket.startsWith('\\\\.\\pipe\\TarsAgentNetwork-'));
});
test('Linux installed UI attaches only to the product system socket and never owns daemon lifetime',async()=>{
 const core=new NetworkCore({binary:process.execPath,stateDirectory:'/must-not-create-private-state',platform:'linux',
  socketPath:'/run/tars-agent-network/core.sock',systemService:true,supervisorFactory:()=>{throw new Error('UI must not spawn a duplicate network core')}});
 core.status=async()=>({BackendState:'NeedsLogin'});
 await core.prepare();core.supervisor.start();await core.stop();
 assert.equal(core.socket,'/run/tars-agent-network/core.sock');
 assert.equal(core.supervisor.phase,'running');
 assert.throws(()=>new NetworkCore({binary:process.execPath,stateDirectory:'/unused',platform:'linux',systemService:true,socketPath:'/run/tailscale/tailscaled.sock'}),/Product system/);
});
