import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath,pathToFileURL} from 'node:url';
const moduleRoot=path.basename(path.dirname(fileURLToPath(import.meta.url)))==='install'?'../src/':'../tars-service/';
const {linuxServicePlan}=await import(new URL(moduleRoot+'linux-service-plan.mjs',import.meta.url));
const {assertGdmXorgUpdate}=await import(new URL(moduleRoot+'gdm-xorg.mjs',import.meta.url));
const {installedRuntime}=await import(new URL(moduleRoot+'runtime.mjs',import.meta.url));
const run=promisify(execFile);
const [action,installation,owner,ownerHome,display,xauthority,userState,readiness]=process.argv.slice(2);
if(readiness!==undefined&&readiness!=='--defer-user-readiness')throw new Error('Unknown service installation option');
const deferred=readiness==='--defer-user-readiness';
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
const powerUnit=path.join('/etc/systemd/system',plan.power.name);
const gatewayUnit=path.join('/etc/systemd/system',plan.gateway.name);
const userDirectory=path.join(ownerHome,'.config/systemd/user');
const userUnit=path.join(userDirectory,plan.workstation.name);
const systemState='/var/lib/tars-agent-desktop';
const gdmFile='/etc/gdm3/custom.conf';
const gdmRecord=path.join(systemState,'gdm-configuration.json');
const autostartDirectory=path.join(ownerHome,'.config/autostart');
const autostartFile=path.join(autostartDirectory,plan.desktop.name);
const registration=path.join(installation,'resources/tars-service/service-registration.json');
async function checkOwnedUnit(file,expected){
 try{const text=await fs.readFile(file,'utf8');if(text!==expected)throw new Error('Existing service configuration differs; refusing to overwrite '+file);return true}catch(error){if(error.code==='ENOENT')return false;throw error}
}
const hadPower=await checkOwnedUnit(powerUnit,plan.power.content);
const hadSystem=await checkOwnedUnit(systemUnit,plan.network.content),hadUser=await checkOwnedUnit(userUnit,plan.workstation.content),hadDesktop=await checkOwnedUnit(autostartFile,plan.desktop.content),hadGateway=await checkOwnedUnit(gatewayUnit,plan.gateway.content);
const userCommand=async args=>{
 const socket='/run/user/'+owner+'/bus';await fs.access(socket);
 return run('runuser',['-u',username,'--','env','XDG_RUNTIME_DIR=/run/user/'+owner,'DBUS_SESSION_BUS_ADDRESS=unix:path='+socket,'systemctl','--user',...args],{timeout:30000});
};
if(action==='uninstall'){
 try{const record=JSON.parse(await fs.readFile(gdmRecord,'utf8'));if(record.path!==gdmFile||typeof record.original!=='string'||typeof record.applied!=='string')throw new Error('Invalid GDM restoration record');if(await fs.readFile(gdmFile,'utf8')===record.applied){const {writeDurable}=await import(pathToFileURL(path.join(installation,'resources/tars-runtime/adapter/src/durable-state.mjs')));await writeDurable(gdmFile,record.original,{mode:0o644});await fs.rm(gdmRecord);}}catch(e){if(e.code!=='ENOENT')throw e}

 if(hadPower){await run('systemctl',['disable','--now',plan.power.name]);await fs.unlink(powerUnit);await run('systemctl',['daemon-reload'])}
 if(hadGateway){await run('systemctl',['disable','--now',plan.gateway.name]);await fs.unlink(gatewayUnit);await run('systemctl',['daemon-reload'])}
 if(hadDesktop)await run('runuser',['-u',username,'--','rm','-f','--',autostartFile]);
 if(hadUser){
  const userBus=await fs.access('/run/user/'+owner+'/bus').then(()=>true,()=>false);
  if(userBus)await userCommand(['disable','--now',plan.workstation.name]);
  else if(!deferred)throw new Error('The workstation owner session is unavailable');
  await run('runuser',['-u',username,'--','rm','-f','--',path.join(userDirectory,'graphical-session.target.wants',plan.workstation.name),userUnit]);
  if(userBus)await userCommand(['daemon-reload']);
 }
 if(hadSystem){await run('systemctl',['disable','--now',plan.network.name],{timeout:30000});await fs.unlink(systemUnit);await run('systemctl',['daemon-reload'])}
 await fs.rm(registration,{force:true});
 console.log('Removed product service registration; pairing, task receipts and original Codex data preserved.');
}else{
 // Reject a conflicting login configuration before enabling or changing services.
 try{
  const item=await fs.lstat(gdmFile);if(!item.isFile()||item.isSymbolicLink()||item.uid!==0||(item.mode&0o022))throw new Error('GDM configuration must be root protected');
  assertGdmXorgUpdate(await fs.readFile(gdmFile,'utf8'),await fs.access(gdmRecord).then(()=>true,()=>false));
 }catch(error){if(error.code!=='ENOENT')throw error}
 const runtime=await installedRuntime(path.join(installation,'resources/tars-runtime'));
 const storeUrl=pathToFileURL(path.join(runtime.root,'src/durable-state.mjs'));
 const {writeDurable}=await import(storeUrl);
 // Ubuntu can restrict unprivileged user namespaces. Configure Chromium's
 // bundled helper during privileged installation instead of disabling sandboxing.
 const sandbox=path.join(installation,'chrome-sandbox');
 const sandboxStat=await fs.lstat(sandbox);
 if(!sandboxStat.isFile()||sandboxStat.uid!==0||(sandboxStat.mode&0o022))throw new Error('Sandbox helper must be a protected root-owned regular file');
 await fs.chmod(sandbox,0o4755);
 const sandboxFile=await fs.open(sandbox,'r');try{await sandboxFile.sync()}finally{await sandboxFile.close()}
 await fs.access('/dev/net/tun');
 const userBus=await fs.access('/run/user/'+owner+'/bus').then(()=>true,()=>false);
 if(!deferred)await userCommand(['show-environment']);
 await run('runuser',['-u',username,'--','mkdir','-p',userDirectory,autostartDirectory]);
 if(await fs.realpath(autostartDirectory)!==autostartDirectory)throw new Error('Symlink autostart directory not accepted');
 const actual=await fs.realpath(userDirectory);if(actual!==userDirectory)throw new Error('Symlink user service directory not accepted');
 const created=[];
 const write=async(file,text,uid,gid)=>{await writeDurable(file,text,{mode:0o644,exclusive:true});created.push(file);await fs.chown(file,uid,gid)};
 try{
  if(!hadDesktop){
   const script='const {writeDurable}=await import(process.argv[1]);await writeDurable(process.argv[2],process.argv[3],{mode:0o644,exclusive:true});';
   await run('runuser',['-u',username,'--',process.execPath,'--input-type=module','-e',script,storeUrl.href,autostartFile,plan.desktop.content]);created.push(autostartFile);
  }
  if(!hadPower)await write(powerUnit,plan.power.content,0,0);
  if(!hadGateway)await write(gatewayUnit,plan.gateway.content,0,0);
  if(!hadSystem)await write(systemUnit,plan.network.content,0,0);
  if(!hadUser){
   const script='const {writeDurable}=await import(process.argv[1]);await writeDurable(process.argv[2],process.argv[3],{mode:0o644,exclusive:true});';
   await run('runuser',['-u',username,'--',process.execPath,'--input-type=module','-e',script,storeUrl.href,userUnit,plan.workstation.content]);created.push(userUnit);
  }
  await run('systemctl',['daemon-reload']);if(userBus)await userCommand(['daemon-reload']);
  if(userBus&&await fs.access('/tmp/.X11-unix/X'+display.slice(1).split('.')[0]).then(()=>true,()=>false))await userCommand(['set-environment','DISPLAY='+display,'XAUTHORITY='+xauthority]);
  await run('systemctl',['enable','--now',plan.network.name],{timeout:30000});
  if(deferred){
   // A boot recovery may precede the owner's login and D-Bus session. Enable
   // only that user's unit; capture starts with their actual graphical session.
   const activation=await fs.readFile(new URL(moduleRoot+'linux-user-activation.mjs',import.meta.url),'utf8');
   const enable=activation+'\nawait enableUserUnit(...process.argv.slice(1));';
   await run('runuser',['-u',username,'--',process.execPath,'--input-type=module','-e',enable,userDirectory,plan.workstation.name]);
   const graphical=await fs.access('/tmp/.X11-unix/X'+display.slice(1).split('.')[0]).then(()=>true,()=>false);
   if(userBus&&graphical)await userCommand(['start',plan.workstation.name]);
  }else{
   await userCommand(['enable','--now',plan.workstation.name]);
   await run('runuser',['-u',username,'--','env','ELECTRON_RUN_AS_NODE=1',path.join(installation,'tars-agent-desktop'),
    path.join(installation,'resources/tars-service/installation-health.mjs'),path.join(installation,'resources/tars-runtime'),userState],{timeout:75000});
  }
  try{
   const stat=await fs.lstat(gdmFile);if(!stat.isFile()||stat.isSymbolicLink()||stat.uid!==0||(stat.mode&0o022))throw new Error('GDM configuration must be root protected');
   const original=await fs.readFile(gdmFile,'utf8'),applied=assertGdmXorgUpdate(original,await fs.access(gdmRecord).then(()=>true,()=>false));
   if(original!==applied){
    await fs.mkdir(systemState,{recursive:true,mode:0o700});
    if(await fs.access(gdmRecord).then(()=>true,()=>false))throw new Error('Existing GDM backup differs; refusing to replace it');
    await writeDurable(gdmRecord,JSON.stringify({path:gdmFile,original,applied}),{mode:0o600,exclusive:true});
    await writeDurable(gdmFile,applied,{mode:0o644});
   }
  }catch(error){if(error.code!=='ENOENT')throw error}
  await run('env',['ELECTRON_RUN_AS_NODE=1',process.execPath,path.join(installation,'resources/tars-service/system-desktop.mjs'),'provision',path.join(installation,'resources/tars-runtime'),'/var/lib/tars-agent-desktop',userState],{timeout:30000});
  await run('systemctl',['enable','--now',plan.gateway.name],{timeout:30000});
  await run('systemctl',['enable','--now',plan.power.name],{timeout:30000});
  const metadata=JSON.stringify({schema:1,platform:'linux',owner,systemDesktop:true,workstationState:path.normalize(userState)});
  await writeDurable(registration,metadata,{mode:0o644});
 }catch(error){
  if(created.includes(powerUnit)){await run('systemctl',['disable','--now',plan.power.name]).catch(()=>{});await fs.rm(powerUnit,{force:true})}
  if(created.includes(gatewayUnit)){await run('systemctl',['disable','--now',plan.gateway.name]).catch(()=>{});await fs.rm(gatewayUnit,{force:true})}
  if(created.includes(autostartFile))await run('runuser',['-u',username,'--','rm','-f','--',autostartFile]);
  if(created.includes(userUnit)){await userCommand(['disable','--now',plan.workstation.name]).catch(()=>{});await run('runuser',['-u',username,'--','rm','-f','--',path.join(userDirectory,'graphical-session.target.wants',plan.workstation.name),userUnit])}
  if(created.includes(systemUnit)){await run('systemctl',['disable','--now',plan.network.name]).catch(()=>{});await fs.rm(systemUnit,{force:true})}
  await run('systemctl',['daemon-reload']).catch(()=>{});await userCommand(['daemon-reload']).catch(()=>{});throw error;
 }
 console.log(deferred?'Recovered network and workstation registration; authenticated graphical-user readiness pending.':'Installed separate privileged product network and unprivileged graphical workstation service.');
}
