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

function loginCore(handler){
 const core=new NetworkCore({binary:process.execPath,stateDirectory:path.join(os.tmpdir(),'tars-login-test')});
 core.request=handler;return core;
}
const authURL='https://login.tailscale.com/a/owned-test';
test('delayed interactive authorization is awaited and concurrent clicks share one login',async()=>{
 let reads=0,starts=0,interactive=0;
 const core=loginCore(async(method,endpoint)=>{
  if(endpoint==='status')return {BackendState:'NeedsLogin',...++reads>=4?{AuthURL:authURL}:{}};
  if(endpoint==='start')starts++;
  if(endpoint==='login-interactive')interactive++;
  return {};
 });
 const first=core.login({timeoutMs:1000,pollMs:1});
 assert.equal(core.login(),first);
 assert.deepEqual(await first,{loginUrl:authURL,alreadyConnected:false});
 assert.equal(starts,1);assert.equal(interactive,1);assert.equal(reads,4);
 let opened=0;await core.openAuthentication(authURL,async url=>{assert.equal(url,authURL);opened++});
 await assert.rejects(core.openAuthentication(authURL,async()=>opened++),/已失效/);
 assert.equal(opened,1);
});
test('already connected network does not trigger another authorization',async()=>{
 const core=loginCore(async(method,endpoint)=>{assert.equal(endpoint,'status');return {BackendState:'Running'}});
 assert.deepEqual(await core.login(),{loginUrl:null,alreadyConnected:true});
});
test('authorization timeout also bounds a hung bridge and permits a retry',async()=>{
 const core=loginCore(()=>new Promise(()=>{}));
 await assert.rejects(core.login({timeoutMs:20,pollMs:1}),/登录超时/);
 assert.equal(core.loginPromise,null);
 core.request=async()=>({BackendState:'Running'});
 assert.equal((await core.login()).alreadyConnected,true);
});
test('stopping cancels an in-flight login and rejects its delayed authorization',async()=>{
 let finishStatus;
 const core=loginCore(()=>new Promise(resolve=>{finishStatus=resolve}));
 const pending=core.login();
 const rejected=assert.rejects(pending,/已取消/);
 await core.stop();await rejected;
 finishStatus({BackendState:'NeedsLogin',AuthURL:authURL});
 await new Promise(resolve=>setImmediate(resolve));
 await assert.rejects(core.openAuthentication(authURL,async()=>assert.fail('stopped login opened browser')),/已失效/);
 assert.equal(core.loginPromise,null);
});
test('managed network suspension cancels a ready authorization before changing preferences',async()=>{
 const calls=[];
 const core=loginCore(async(method,endpoint,body)=>{calls.push({method,endpoint,body});return {BackendState:'NeedsLogin',AuthURL:authURL}});
 core.systemService=true;
 await core.login();await core.suspend();
 assert.deepEqual(calls.at(-1),{method:'PATCH',endpoint:'prefs',body:{WantRunning:false,WantRunningSet:true}});
 await assert.rejects(core.openAuthentication(authURL,async()=>assert.fail('stale login opened browser')),/已失效/);
});
test('untrusted authorization URLs are rejected before opening a browser',async()=>{
 for(const url of ['http://login.tailscale.com/a/test','https://login.tailscale.com.evil.example/a','https://user:pass@login.tailscale.com/a','https://login.tailscale.com:444/a']){
  const core=loginCore(async()=>({BackendState:'NeedsLogin',AuthURL:url}));
  await assert.rejects(core.login(),/无效的授权地址/);
  assert.equal(core.authenticationUrl,null);
 }
});
test('failure clears shared login state and never reports authentication success',async()=>{
 const core=loginCore(async()=>{throw new Error('transport failed')});
 await assert.rejects(core.login(),/transport failed/);
 assert.equal(core.loginPromise,null);assert.equal(core.authenticationUrl,null);
});
test('Windows service login enables unattended mode before any one-shot status bridge closes',async()=>{
 const calls=[];
 const core=loginCore(async(method,endpoint,body)=>{calls.push({method,endpoint,body});return {BackendState:'NeedsLogin',AuthURL:authURL}});
 core.platform='win32';core.systemService=true;
 assert.equal((await core.login()).loginUrl,authURL);
 assert.deepEqual(calls[0],{method:'PATCH',endpoint:'prefs',body:{WantRunning:true,WantRunningSet:true,ForceDaemon:true,ForceDaemonSet:true}});
 assert.equal(calls[1].endpoint,'status');
});
test('canceling a login propagates to its real pending local API socket',{skip:process.platform==='win32'},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'tars-login-cancel-'));
 const core=new NetworkCore({binary:process.execPath,stateDirectory:root});
 let received,closed;
 const gotRequest=new Promise(resolve=>received=resolve),gotClose=new Promise(resolve=>closed=resolve);
 const server=http.createServer((request,response)=>{request.on('close',closed);received();});
 try{
  await new Promise(resolve=>server.listen(core.socket,resolve));
  const login=core.login();const rejected=assert.rejects(login,/已取消/);
  await gotRequest;await core.stop();await rejected;
  let timer;try{await Promise.race([gotClose,new Promise((_,reject)=>timer=setTimeout(()=>reject(new Error('Canceled login retained its socket')),1000))]);}finally{clearTimeout(timer)}
 }finally{await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true});}
});
