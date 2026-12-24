import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const moduleRoot=path.basename(path.dirname(fileURLToPath(import.meta.url)))==='install'?'../src/':'../tars-service/';
const {linuxServicePlan}=await import(new URL(moduleRoot+'linux-service-plan.mjs',import.meta.url));
const {installedRuntime}=await import(new URL(moduleRoot+'runtime.mjs',import.meta.url));
const run=promisify(execFile);
const [action,installation,owner,ownerHome,display,xauthority,userState]=process.argv.slice(2);
if(process.platform!=='linux'||process.getuid()!==0||!['install','uninstall'].includes(action))throw new Error('Privileged Linux service installer required');
if(!installation?.startsWith('/opt/tars-agent/')||!Number.isInteger(Number(owner))||Number(owner)<1||![ownerHome,xauthority,userState].every(value=>path.isAbsolute(value||'')&&!/[\r\n\0]/.test(value)))throw new Error('Explicit protected installation and interactive owner required');
const installationReal=await fs.realpath(installation);
if(installationReal!==installation)throw new Error('Symlink installation not accepted');
for(let current=installation;current!=='/';current=path.dirname(current)){
 const stat=await fs.stat(current);if(stat.uid!==0||(stat.mode&0o022))throw new Error('Service installation must be root-owned and not writable by ordinary users');
}
const homeStat=await fs.stat(ownerHome);if(homeStat.uid!==Number(owner))throw new Error('Interactive home owner mismatch');
const account=(await run('getent',['passwd',owner])).stdout.trim().split(':');
if(account.length<7||Number(account[2])!==Number(owner)||account[5]!==ownerHome)throw new Error('Interactive account mismatch');
const username=account[0];
if(!userState.startsWith(ownerHome+'/')||!xauthority.startsWith(ownerHome+'/')&&!xauthority.startsWith('/run/user/'+owner+'/'))throw new Error('User state and graphical identity must belong to the selected home');
const plan=linuxServicePlan({installDirectory:installation,userStateDirectory:userState,userId:Number(owner),display,xauthority});
const systemUnit=path.join('/etc/systemd/system',plan.network.name);
const userDirectory=path.join(ownerHome,'.config/systemd/user');
const userUnit=path.join(userDirectory,plan.workstation.name);
const registration=path.join(installation,'resources/tars-service/service-registration.json');
async function checkOwnedUnit(file,expected){
 try{const text=await fs.readFile(file,'utf8');if(text!==expected)throw new Error('Existing service configuration differs; refusing to overwrite '+file);return true}catch(error){if(error.code==='ENOENT')return false;throw error}
}
const hadSystem=await checkOwnedUnit(systemUnit,plan.network.content),hadUser=await checkOwnedUnit(userUnit,plan.workstation.content);
const userCommand=async args=>{
 const socket='/run/user/'+owner+'/bus';await fs.access(socket);
 return run('runuser',['-u',username,'--','env','XDG_RUNTIME_DIR=/run/user/'+owner,'DBUS_SESSION_BUS_ADDRESS=unix:path='+socket,'systemctl','--user',...args],{timeout:30000});
};
if(action==='uninstall'){
 if(hadUser){await userCommand(['disable','--now',plan.workstation.name]);await run('runuser',['-u',username,'--','rm','--',userUnit]);await userCommand(['daemon-reload'])}
 if(hadSystem){await run('systemctl',['disable','--now',plan.network.name],{timeout:30000});await fs.unlink(systemUnit);await run('systemctl',['daemon-reload'])}
 await fs.rm(registration,{force:true});
 console.log('Removed product service registration; pairing, task receipts and original Codex data preserved.');
}else{
 await installedRuntime(path.join(installation,'resources/tars-runtime'));
 await fs.access('/dev/net/tun');
 await userCommand(['show-environment']);
 await run('runuser',['-u',username,'--','mkdir','-p',userDirectory]);
 const actual=await fs.realpath(userDirectory);if(actual!==userDirectory)throw new Error('Symlink user service directory not accepted');
 const created=[];
 const write=async(file,text,uid,gid)=>{const next=file+'.tars-installing';await fs.writeFile(next,text,{mode:0o644,flag:'wx'});try{await fs.chown(next,uid,gid);await fs.rename(next,file)}catch(error){await fs.rm(next,{force:true});throw error}created.push(file)};
 try{
  if(!hadSystem)await write(systemUnit,plan.network.content,0,0);
  if(!hadUser){
   const script='import fs from \'node:fs/promises\';await fs.writeFile(process.argv[1],process.argv[2],{mode:0o644,flag:\'wx\'});';
   await run('runuser',['-u',username,'--',process.execPath,'--input-type=module','-e',script,userUnit,plan.workstation.content]);created.push(userUnit);
  }
  await run('systemctl',['daemon-reload']);await userCommand(['daemon-reload']);
  await run('systemctl',['enable','--now',plan.network.name],{timeout:30000});
  await userCommand(['enable','--now',plan.workstation.name]);
  await run('runuser',['-u',username,'--','env','ELECTRON_RUN_AS_NODE=1',path.join(installation,'tars-agent-desktop'),
   path.join(installation,'resources/tars-service/installation-health.mjs'),path.join(installation,'resources/tars-runtime'),userState],{timeout:75000});
  const metadata=JSON.stringify({schema:1,platform:'linux',owner,workstationState:path.normalize(userState)});
  const temporary=registration+'.installing';
  await fs.writeFile(temporary,metadata,{mode:0o644,flag:'wx'});
  try{await fs.rename(temporary,registration)}finally{await fs.rm(temporary,{force:true})}
 }catch(error){
  if(created.includes(userUnit)){await userCommand(['disable','--now',plan.workstation.name]).catch(()=>{});await run('runuser',['-u',username,'--','rm','-f','--',userUnit])}
  if(created.includes(systemUnit)){await run('systemctl',['disable','--now',plan.network.name]).catch(()=>{});await fs.rm(systemUnit,{force:true})}
  await run('systemctl',['daemon-reload']).catch(()=>{});await userCommand(['daemon-reload']).catch(()=>{});throw error;
 }
 console.log('Installed separate privileged product network and unprivileged graphical workstation service.');
}
