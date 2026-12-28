import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {installedRuntime} from './runtime.mjs';
import {NetworkCore} from './network.mjs';
import {WorkstationHost} from './workstation.mjs';
import {migrateUnattendedServe} from './private-serve.mjs';
const [mode,runtimeDirectory,state,socket,owner]=process.argv.slice(2);
if(!['linux','win32'].includes(process.platform)||!['network','workstation'].includes(mode))throw new Error('Unsupported desktop service role');
const runtime=await installedRuntime(runtimeDirectory);
let host,controller,watchdog,stopping=false;const stop=async()=>{if(stopping)return;stopping=true;clearInterval(watchdog);controller?.closeAllConnections();await new Promise(resolve=>controller?controller.close(resolve):resolve());await host?.stop();process.exit(0)};
process.once('SIGTERM',stop);process.once('SIGINT',stop);
if(mode==='network'){
 if(process.platform!=='linux')throw new Error('Windows network lifetime is owned by SCM');
 if(process.getuid()!==0||state!=='/var/lib/tars-agent-network'||socket!=='/run/tars-agent-network/core.sock'||!/^\d+$/.test(owner)||Number(owner)<1)throw new Error('Invalid privileged network service configuration');
 const parent=await fs.stat(path.dirname(socket));if(parent.uid!==0||(parent.mode&0o022)!==0)throw new Error('System socket directory must be root owned and protected');
 host=new NetworkCore({binary:runtime.network,stateDirectory:state,socketPath:socket});await host.prepare({userspace:false});host.supervisor.start();
 let operatorReady=false,operatorPid=null,configuring=false,migrationPid=null;
 // Set the operator after every core restart. No UI or user capture runs in this service.
 const refresh=setInterval(async()=>{
  const pid=host.supervisor.process?.pid;if(stopping||configuring||!pid||operatorPid===pid&&migrationPid===pid)return;
  configuring=true;try{
   if(operatorPid!==pid){await host.request('PATCH','prefs',{OperatorUser:owner,OperatorUserSet:true});if(host.supervisor.process?.pid===pid){operatorPid=pid;operatorReady=true}}
   if(operatorReady&&migrationPid!==pid&&(await migrateUnattendedServe(host)).ready)migrationPid=pid;
  }catch{if(operatorPid!==pid)operatorReady=false}finally{configuring=false}
 },1000);
 refresh.unref();
 const deadline=Date.now()+20000;while(!operatorReady&&Date.now()<deadline&&!stopping)await new Promise(resolve=>setTimeout(resolve,100));
 if(!operatorReady){await host.stop();throw new Error('System network operator could not be configured')}
}else{
 if(!path.isAbsolute(state||'')||process.platform==='linux'&&(process.getuid()===0||!/^:\d+(?:\.\d+)?$/.test(process.env.DISPLAY||'')))throw new Error('Workstation capture must run in an unprivileged graphical session');
 host=new WorkstationHost({root:runtime.root,stateDirectory:state,runtimeDefaults:{mediaPython:runtime.python,mediaDirectory:runtime.mediaDirectory,browserExecutable:runtime.browser,windowsCaptureDirectory:runtime.windowsCaptureDirectory}});
 await host.prepare();
 const {ServiceManager,createController}=await import(pathToFileURL(path.join(runtime.root,'src/service-control.mjs')));
 let paused=false;
 const manager=new ServiceManager(state,{probe:async()=>{try{return await host.health()}catch{return {ok:false,paused}}},restart:()=>{paused=false;return host.restart()}});
 await manager.init();controller=createController({token:host.pairingKey(),state,manager,workstation:{
  start:()=>{paused=false;return host.start()},stop:()=>{paused=true;return host.stop()},configure:values=>host.configure(values)
 }});
 await new Promise((resolve,reject)=>{controller.once('error',reject);controller.listen(3190,'127.0.0.1',resolve)});
 let checking=false;watchdog=setInterval(async()=>{if(checking||stopping||paused)return;checking=true;try{await manager.tick()}finally{checking=false}},5000);watchdog.unref();
 // Recovery is reachable even when the adapter fails its startup checks.
 await host.start().catch(()=>{});
}
// Supervisors intentionally unref restart timers; a managed service must stay alive during recovery.
const keepAlive=setInterval(()=>{
 if(mode==='network'&&host.supervisor?.phase==='failed'){clearInterval(keepAlive);host.stop().finally(()=>process.exit(1))}
},1000);
