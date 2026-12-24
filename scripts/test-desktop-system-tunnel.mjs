import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {NetworkCore} from '../desktop/src/network.mjs';
const root=process.cwd(),run=promisify(execFile);
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||process.platform!=='linux')throw new Error('Owned Linux acceptance only');
if(process.argv[2]==='--operator-child'){
 const socket=process.argv[3];if(process.getuid()===0||!socket?.startsWith(path.join(root,'.state/system-tunnel-')))throw new Error('Invalid operator test');
 const core=new NetworkCore({binary:'/unused',stateDirectory:'/unused',socketPath:socket});
 await core.request('PATCH','prefs',{WantRunning:false,WantRunningSet:true});
 console.log(JSON.stringify({operatorCanManage:true,backend:(await core.status()).BackendState}));
 process.exit(0);
}
if(process.argv[2]==='--namespace-child'){
 const state=process.argv[3],uid=Number(process.argv[4]);
 if(process.getuid()!==0||!state?.startsWith(path.join(root,'.state/system-tunnel-'))||!Number.isInteger(uid)||uid<=0)throw new Error('Invalid isolated core test');
 if(!/^net:\[[0-9]+\]$/.test(process.env.TARS_TEST_PARENT_NETNS||'')||(await fs.readlink('/proc/self/ns/net'))===process.env.TARS_TEST_PARENT_NETNS)throw new Error('Refusing host network namespace');
 await run('mount',['--make-rprivate','/']);await run('mount',['-t','sysfs','sysfs','/sys']);
 await run('ip',['link','set','lo','up']);
 const publicSocket=path.join(state,'socket');await fs.mkdir(publicSocket,{mode:0o755});
 const core=new NetworkCore({binary:path.join(root,'.state/desktop-core-build/tars-agent-network'),stateDirectory:path.join(state,'network'),socketPath:path.join(publicSocket,'core.sock')});
 let logs='';
 try{
  await core.prepare({userspace:false});core.supervisor.start();
  core.supervisor.on('status',()=>{const child=core.supervisor.process;if(child&&!child.tarsTestLogs){child.tarsTestLogs=true;for(const stream of [child.stdout,child.stderr])stream?.on('data',data=>{if(logs.length<262144)logs+=data})}});
  let status;const end=Date.now()+30000;
  while(Date.now()<end){try{status=await core.status();if(status.BackendState)break}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
  if(!status?.BackendState||status.CurrentTailnet)throw new Error('Fresh namespace core startup failed or unexpected authenticated identity');
  const links=JSON.parse((await run('ip',['-json','link','show'])).stdout);
  if(!links.some(link=>link.ifname==='tarsagent0'))throw new Error('Actual product TUN interface was not created');
  const operatorArgs=['--reuid',String(uid),'--regid',String(process.getgid()),'--clear-groups',process.execPath,path.join(root,'scripts/test-desktop-system-tunnel.mjs'),'--operator-child',core.socket];
  let unauthorizedRejected=false;try{await run('setpriv',operatorArgs,{timeout:15000})}catch{unauthorizedRejected=true}
  if(!unauthorizedRejected)throw new Error('Unconfigured local user could change root network preferences');
  await core.request('PATCH','prefs',{OperatorUser:String(uid),OperatorUserSet:true});
  const operator=JSON.parse((await run('setpriv',operatorArgs,{timeout:15000})).stdout);
  if(operator.operatorCanManage!==true)throw new Error('Configured user cannot operate private system core');
  if((await fs.stat(path.join(state,'network'))).mode&0o077)throw new Error('System network identity directory accessible to other users');
  const result={backend:status.BackendState,actualTun:true,interfaces:links.map(link=>link.ifname),isolatedNetworkNamespace:true,joinedTailnet:false,systemDaemonUsed:false,unauthorizedRejected,operatorCanManage:true,privateStateProtected:true};
  const output=path.join(state,'result.json');await fs.writeFile(output,JSON.stringify(result,null,2),{mode:0o600});await fs.chown(output,uid,process.getgid());
 }finally{await core.stop();const log=path.join(state,'private-core.log');await fs.writeFile(log,logs,{mode:0o600});await fs.chown(log,uid,process.getgid());await fs.rm(path.join(state,'network'),{recursive:true,force:true});}
 console.log('Bundled Linux system-mode core created its own real TUN in an isolated network namespace; no account joined, no host routing changed.');
}else{
 const password=process.env.TARS_TEST_SUDO_PASSWORD;delete process.env.TARS_TEST_SUDO_PASSWORD;
 if(!password)throw new Error('Authorized privilege input required');
 const state=await fs.mkdtemp(path.join(root,'.state/system-tunnel-'));
 const parentNs=await fs.readlink('/proc/self/ns/net');
 const output=await new Promise((resolve,reject)=>{
  const child=spawn('sudo',['-S','--preserve-env=TARS_TEST_ISOLATED_DESKTOP,TARS_TEST_PARENT_NETNS','unshare','--net','--mount','--pid','--fork','--kill-child',process.execPath,path.join(root,'scripts/test-desktop-system-tunnel.mjs'),'--namespace-child',state,String(process.getuid())],
   {env:{...process.env,TARS_TEST_PARENT_NETNS:parentNs},stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='';child.stdout.on('data',data=>stdout+=data);child.stderr.on('data',data=>{if(stderr.length<65536)stderr+=data});child.once('error',reject);
  const timer=setTimeout(()=>{child.kill('SIGTERM');reject(new Error('System tunnel test exceeded deadline'))},45000);
  child.once('exit',async code=>{clearTimeout(timer);await fs.writeFile(path.join(state,'private-runner-error.log'),stderr,{mode:0o600});code===0?resolve(stdout):reject(new Error('System tunnel acceptance failed; inspect owned private error log'))});child.stdin.end(password+'\n');
 });
 await fs.writeFile(path.join(state,'runner.log'),output);console.log(output.trim());
}
