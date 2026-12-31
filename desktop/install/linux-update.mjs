import fs from 'node:fs/promises';
import {createReadStream,constants} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath,pathToFileURL} from 'node:url';

const run=promisify(execFile),here=path.dirname(fileURLToPath(import.meta.url));
const GUARD='/opt/tars-agent/.tars-agent-update-recovery';
const UNIT='/etc/systemd/system/tars-agent-update-recovery.service';
const UNIT_NAME=path.basename(UNIT);
const TIMER='/etc/systemd/system/tars-agent-update-recovery.timer';
const TIMER_NAME=path.basename(TIMER);
const moduleRoot=path.basename(here)==='install'?'../src/':'../tars-service/';
const POLICY_STORE='/opt/tars-agent/.tars-agent-update-policy';
async function readBounded(file,limit=16384){
 const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const item=await handle.stat();if(!item.isFile()||item.size>limit)throw new Error('Invalid bounded update metadata');return await handle.readFile('utf8')}
 finally{await handle.close()}
}
async function authorizeSignedUpdate(installation,envelopeFile){
 const {authorizeUpdate}=await import(new URL(moduleRoot+'update-authorization.mjs',import.meta.url));
 await assertProtected(installation);
 const policyFile=path.join(installation,'resources/tars-service/update-trust.json');
 await assertProtected(path.dirname(policyFile));
 const policyInfo=await fs.lstat(policyFile);
 if(!policyInfo.isFile()||policyInfo.isSymbolicLink()||policyInfo.uid!==0||(policyInfo.mode&0o022))throw new Error('Installed update policy is not protected');
 const policy=JSON.parse(await readBounded(policyFile));
 await fs.mkdir(POLICY_STORE,{recursive:true,mode:0o700});await assertProtected(POLICY_STORE);await syncDirectory('/opt/tars-agent');
 const stateFile=path.join(POLICY_STORE,createHash('sha256').update(installation).digest('hex')+'.json');
 const previous=await exists(stateFile)?JSON.parse(await readBounded(stateFile)):null;
 const envelope=await readBounded(envelopeFile);
 const result=authorizeUpdate(envelope,{policy,previous,platform:'linux',architecture:process.arch});
 // Persist the authorization before stopping anything. An interrupted release
 // may retry this exact manifest; an older or substituted release may not.
 await writeJournal(stateFile,JSON.stringify(result.authorization));
 return result.release;
}

const checked=async(command,args,options={})=>run(command,args,{timeout:45000,maxBuffer:1024*1024,...options});
const exists=file=>fs.lstat(file).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error});
export async function syncDirectory(directory){const file=await fs.open(directory,'r');try{await file.sync()}finally{await file.close()}}
export async function writeJournal(file,value){
 const temporary=file+'.'+randomBytes(16).toString('hex')+'.tmp';let handle;
 try{
  handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(value);await handle.sync();await handle.close();handle=null;
  await fs.rename(temporary,file);await syncDirectory(path.dirname(file));
 }finally{await handle?.close();await fs.rm(temporary,{force:true});}
}
export function validateProfile(profile){
 if(!profile||profile.schema!==1||!/^[a-f0-9]{32}$/.test(profile.transaction)||!['staging','prepared','committed'].includes(profile.phase)||!/^[a-f0-9]{64}$/.test(profile.identityHash))throw new Error('Invalid Linux update journal');
 if(typeof profile.installation!=='string'||path.posix.dirname(profile.installation)!=='/opt/tars-agent'||!/^[-A-Za-z0-9_. ]+$/.test(path.posix.basename(profile.installation))||path.posix.basename(profile.installation).startsWith('.'))throw new Error('Update installation must be a direct protected product directory');
 if(!Number.isInteger(profile.owner)||profile.owner<1||typeof profile.ownerHome!=='string'||!path.posix.isAbsolute(profile.ownerHome)||path.posix.normalize(profile.ownerHome)!==profile.ownerHome)throw new Error('Invalid update owner');
 for(const name of ['state','xauthority']){
  const value=profile[name];
  if(typeof value!=='string'||!path.posix.isAbsolute(value)||path.posix.normalize(value)!==value||/[\r\n\0]/.test(value)||
   !(value.startsWith(profile.ownerHome+'/')||name==='xauthority'&&value.startsWith('/run/user/'+profile.owner+'/')))throw new Error('Update user path escapes its owner');
 }
 if(!/^:\d+$/.test(profile.display)||profile.ownerHome==='/'||/[\r\n\0]/.test(profile.ownerHome))throw new Error('Invalid update graphical identity');
 return profile;
}
export async function assertProtected(directory){
 for(let current=directory;;current=path.dirname(current)){
  const item=await fs.lstat(current);
  if(!item.isDirectory()||item.isSymbolicLink()||item.uid!==0||(item.mode&0o022))throw new Error('Update directory must be protected and root owned');
  if(current==='/')break;
 }
}
async function hashFile(file){const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex')}
export async function snapshotArchive(source,destination,limit=1024*1024*1024){
 const input=await fs.open(source,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);let output;
 try{
  const info=await input.stat();
  if(!info.isFile()||info.size>limit)throw new Error('Update archive must be a bounded regular file');
  output=await fs.open(destination,'wx',0o600);let bytes=0;
  const buffer=Buffer.alloc(1024*1024);
  for(;;){
   const {bytesRead}=await input.read(buffer,0,buffer.length,null);if(!bytesRead)break;
   bytes+=bytesRead;if(bytes>limit)throw new Error('Update archive grew beyond its size limit');
   await output.writeFile(buffer.subarray(0,bytesRead));
  }
  await output.sync();await syncDirectory(path.dirname(destination));
 }finally{await input.close();await output?.close()}
}
const journalPath=path.join(GUARD,'journal.json');
const backupFor=profile=>path.join('/opt/tars-agent','.tars-previous-'+profile.transaction);
const incomingFor=profile=>path.join('/opt/tars-agent','.tars-update-'+profile.transaction);
const archiveFor=profile=>path.join(GUARD,'archive-'+profile.transaction+'.tar');
async function identityPreserved(profile){
 if((await fs.stat(profile.ownerHome)).uid!==profile.owner)throw new Error('Update owner home identity changed');
 if(await hashFile(path.join(profile.state,'access-token'))!==profile.identityHash)throw new Error('Update workstation identity changed');
}
async function waitForNetwork(){
 const status=()=>new Promise((resolve,reject)=>{
  const request=http.get({socketPath:'/run/tars-agent-network/core.sock',path:'/localapi/v0/status',headers:{Host:'local-tailscaled.sock'}},response=>{
   let bytes=0;const parts=[];
   response.on('data',chunk=>{bytes+=chunk.length;if(bytes>1024*1024){request.destroy(new Error('Oversized network recovery status'));return}parts.push(chunk)});
   response.on('end',()=>{try{resolve(response.statusCode===200&&typeof JSON.parse(Buffer.concat(parts).toString()).BackendState==='string')}catch(error){reject(error)}});
   response.on('error',reject);
  });request.setTimeout(2000,()=>request.destroy(new Error('Network recovery probe timed out')));request.on('error',reject);
 });
 const deadline=Date.now()+30000;
 while(Date.now()<deadline){if(await status().catch(()=>false))return;await new Promise(resolve=>setTimeout(resolve,250));}
 throw new Error('Recovered embedded network LocalAPI is not ready');
}
async function trustedExecutable(profile){
 const backup=backupFor(profile);
 // A committed backup may already be partially deleted when power is lost.
 // Only the authenticated installation is a valid runtime after commit.
 return path.join(profile.phase!=='committed'&&await exists(backup)?backup:profile.installation,'tars-agent-desktop');
}
async function services(profile,action,deferred=false){
 await checked(await trustedExecutable(profile),[path.join(GUARD,'install/linux-services.mjs'),action,profile.installation,String(profile.owner),profile.ownerHome,profile.display,profile.xauthority,profile.state,...deferred?['--defer-user-readiness']:[]],
  {timeout:120000,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});
 await syncDirectory('/etc/systemd/system');
 const systemActivation='/etc/systemd/system/multi-user.target.wants';
 if(await exists(systemActivation))await syncDirectory(systemActivation);
 const userDirectory=path.join(profile.ownerHome,'.config/systemd/user');
 if(await exists(userDirectory))await syncDirectory(userDirectory);
 const userActivation=path.join(userDirectory,'graphical-session.target.wants');
 if(await exists(userActivation))await syncDirectory(userActivation);
}
function bootstrap(profile){
 const quote=value=>"'"+value.replaceAll("'","'\\''")+"'";
 return '#!/bin/sh\nset -eu\n'+
  'if [ -f '+quote(journalPath)+' ] && grep -Fq '+quote('"phase":"committed"')+' '+quote(journalPath)+'; then runtime='+quote(path.join(profile.installation,'tars-agent-desktop'))+'; elif [ -x '+quote(path.join(backupFor(profile),'tars-agent-desktop'))+' ]; then runtime='+quote(path.join(backupFor(profile),'tars-agent-desktop'))+'; else runtime='+quote(path.join(profile.installation,'tars-agent-desktop'))+'; fi\n'+
  'exec env ELECTRON_RUN_AS_NODE=1 "$runtime" '+quote(path.join(GUARD,'linux-update.mjs'))+' recover '+quote(GUARD)+' --locked\n';
}
async function initialize(profile){
 await fs.mkdir(path.join(GUARD,'install'),{recursive:true,mode:0o700});await fs.mkdir(path.join(GUARD,'src'),{recursive:true,mode:0o700});
 for(const name of ['linux-update.mjs','linux-services.mjs'])await writeJournal(path.join(GUARD,name==='linux-update.mjs'?name:'install/'+name),await fs.readFile(path.join(here,name)));
 const serviceDirectory=path.basename(here)==='install'?path.join(here,'../src'):path.join(here,'../tars-service');
 for(const name of ['linux-service-plan.mjs','runtime.mjs','linux-user-activation.mjs','gdm-xorg.mjs'])await writeJournal(path.join(GUARD,'src',name),await fs.readFile(path.join(serviceDirectory,name)));
 await writeJournal(path.join(GUARD,'recover.sh'),bootstrap(profile));
 const unit=['[Unit]','Description=HkAagent interrupted update recovery','After=network-online.target systemd-user-sessions.service','Wants=network-online.target',
  'StartLimitIntervalSec=300','StartLimitBurst=4','','[Service]','Type=oneshot','UMask=0077',
  'ExecStart=/usr/bin/flock --nonblock --conflict-exit-code 75 '+GUARD+'/update.lock /bin/sh '+GUARD+'/recover.sh',
  'SuccessExitStatus=75','Restart=on-failure','RestartSec=30','TimeoutStartSec=180','','[Install]','WantedBy=multi-user.target',''].join('\n');
 if(await exists(UNIT)){
  const previous=await fs.readFile(UNIT,'utf8');
  if(previous!==unit)throw new Error('Existing recovery service belongs to another product');
 }
 const timer=['[Unit]','Description=HkAagent update process recovery watchdog','','[Timer]','OnActiveSec=30','OnUnitInactiveSec=30','AccuracySec=1',
  'Unit='+UNIT_NAME,'','[Install]','WantedBy=timers.target',''].join('\n');
 if(await exists(TIMER)&&await fs.readFile(TIMER,'utf8')!==timer)throw new Error('Existing recovery timer belongs to another product');
 await writeJournal(UNIT,unit);await writeJournal(TIMER,timer);
 await writeJournal(journalPath,JSON.stringify(profile));
 await checked('systemctl',['daemon-reload']);await checked('systemctl',['enable',UNIT_NAME]);await checked('systemctl',['enable','--now',TIMER_NAME]);
 await syncDirectory('/etc/systemd/system/multi-user.target.wants');await syncDirectory('/etc/systemd/system/timers.target.wants');
}
async function cleanup(){
 await fs.rm(journalPath,{force:true});await syncDirectory(GUARD);
 if(await exists(TIMER)){
  await checked('systemctl',['disable','--now',TIMER_NAME]);await fs.rm(TIMER);await syncDirectory(path.dirname(TIMER));
 }
 if(await exists(UNIT)){
  await checked('systemctl',['disable',UNIT_NAME]);await fs.rm(UNIT);await syncDirectory(path.dirname(UNIT));
 }
 await checked('systemctl',['daemon-reload']);
}
async function checkpoint(phase){
 if(!process.env.TARS_TEST_UPDATE_CHECKPOINT)return;
 if(process.env.TARS_TEST_OWNED_LINUX_VM!=='true'||os.hostname()!=='tars-acceptance-linux')throw new Error('Update interruption injection requires the owned Linux VM');
 if(process.env.TARS_TEST_UPDATE_CHECKPOINT===phase){
  await writeJournal(path.join(GUARD,'checkpoint.json'),JSON.stringify({phase,pid:process.pid}));
  await new Promise(resolve=>setTimeout(resolve,120000));throw new Error('Owned update checkpoint was not externally interrupted');
 }
}
async function recover(profile,deferred=true){
 validateProfile(profile);await identityPreserved(profile);
 const backup=backupFor(profile),incoming=incomingFor(profile);
 if(profile.phase==='staging'){
  // Extraction is journaled too: a power cut must not leak one full package
  // and staging tree per retry, or touch the still-running installation.
  await assertProtected(profile.installation);
  if(await exists(incoming)){await assertProtected(incoming);await fs.rm(incoming,{recursive:true});}
  await fs.rm(archiveFor(profile),{force:true});await syncDirectory('/opt/tars-agent');await cleanup();
  return {recovered:true,stagingDiscarded:true,identityPreserved:true};
 }
 if(profile.phase==='prepared'&&await exists(backup)){
  await assertProtected(backup);
  if(await exists(profile.installation)){
   await assertProtected(profile.installation);await services(profile,'uninstall',deferred);await fs.rm(profile.installation,{recursive:true});
  }
  await fs.rename(backup,profile.installation);await syncDirectory('/opt/tars-agent');
 }
 await assertProtected(profile.installation);await services(profile,'install',deferred);
 await identityPreserved(profile);
 if((await checked('systemctl',['is-active','tars-agent-network.service'])).stdout.trim()!=='active')throw new Error('Recovered network service is not running');
 await waitForNetwork();
 for(const directory of [backup,incoming])if(await exists(directory)){await assertProtected(directory);await fs.rm(directory,{recursive:true});}
 await fs.rm(archiveFor(profile),{force:true});await syncDirectory('/opt/tars-agent');await cleanup();
 return {recovered:true,committedVersionKept:profile.phase==='committed',identityPreserved:true,userReadinessPending:deferred};
}
async function update(args,signedRelease=null){
 const [installation,archive,archiveHash,owner,ownerHome,display,xauthority,state]=args;
 if(args.length!==8||!path.isAbsolute(archive||'')||!/^[a-f0-9]{64}$/i.test(archiveHash||''))throw new Error('Explicit managed update archive and checksum required');
 const profile=validateProfile({schema:1,transaction:randomBytes(16).toString('hex'),phase:'staging',installation,owner:Number(owner),ownerHome,display,xauthority,state,identityHash:await hashFile(path.join(state,'access-token'))});
 await assertProtected(installation);await identityPreserved(profile);
 // A user-edited GDM setting must fail before the current services are stopped.
 try{
  const file='/etc/gdm3/custom.conf',item=await fs.lstat(file);
  if(!item.isFile()||item.isSymbolicLink()||item.uid!==0||(item.mode&0o022))throw new Error('GDM configuration must be root protected');
  const {assertGdmXorgUpdate}=await import(new URL(moduleRoot+'gdm-xorg.mjs',import.meta.url));
  assertGdmXorgUpdate(await readBounded(file,256*1024),await exists('/var/lib/tars-agent-desktop/gdm-configuration.json'));
 }catch(error){if(error.code!=='ENOENT')throw error}
 const incoming=incomingFor(profile),backup=backupFor(profile),snapshot=archiveFor(profile);
 let touched=false,initialized=false;
 try{
  await initialize(profile);initialized=true;
  await fs.mkdir(incoming,{mode:0o700});await syncDirectory('/opt/tars-agent');
  await checkpoint('staging');
  await snapshotArchive(archive,snapshot);const size=(await fs.stat(snapshot)).size;
  if(size>1024*1024*1024||signedRelease&&size!==signedRelease.artifact.bytes||await hashFile(snapshot)!==archiveHash.toLowerCase())throw new Error('Update archive checksum or size mismatch');
  const manifest=JSON.parse(await fs.readFile(path.join(installation,'resources/tars-runtime/manifest.json'),'utf8'));
  const python=manifest.components?.python?.path;
  if(python!=='python/bin/python3')throw new Error('Installed update extraction runtime is unavailable');
  await checked(path.join(installation,'resources/tars-runtime',python),[path.join(here,'extract-linux-update.py'),snapshot,incoming],{timeout:240000});
  for(const relative of ['tars-agent-desktop','resources/app.asar','resources/tars-runtime/manifest.json','resources/tars-runtime/adapter/src/durable-state.mjs','resources/tars-install/linux-services.mjs','resources/tars-service/installation-health.mjs']){
   const file=path.join(incoming,relative),item=await fs.lstat(file).catch(error=>{
    if(error.code==='ENOENT')throw new Error('Incomplete update package: '+relative);throw error;
   });
   if(!item.isFile()||item.isSymbolicLink())throw new Error('Incomplete update package: '+relative);
  }
  if(signedRelease){
   const nextPolicy=JSON.parse(await readBounded(path.join(incoming,'resources/tars-service/update-trust.json')));
   if(nextPolicy.schema!==1||nextPolicy.channel!==signedRelease.channel||nextPolicy.installedSequence!==signedRelease.sequence||
    !nextPolicy.trustedKeys||!Object.keys(nextPolicy.trustedKeys).length)throw new Error('Signed package does not carry the matching installed update policy');
  }
  await fs.chmod(incoming,0o755);await syncDirectory(incoming);
  profile.phase='prepared';await writeJournal(journalPath,JSON.stringify(profile));touched=true;
  await fs.rm(snapshot);await syncDirectory(GUARD);
  await services(profile,'uninstall');await checkpoint('services-stopped');
  await fs.rename(installation,backup);await syncDirectory('/opt/tars-agent');await checkpoint('old-moved');
  await fs.rename(incoming,installation);await syncDirectory('/opt/tars-agent');await checkpoint('new-moved');
  await services(profile,'install');await identityPreserved(profile);
  profile.phase='committed';await writeJournal(journalPath,JSON.stringify(profile));await checkpoint('committed');
  await fs.rm(backup,{recursive:true});await syncDirectory('/opt/tars-agent');await cleanup();
  return {updated:true,authenticatedReady:true,identityPreserved:true,archiveSha256:archiveHash.toLowerCase()};
 }catch(error){
  if(profile.phase==='committed')throw new Error('Authenticated update retained; cleanup recovery pending: '+error.message);
  if(touched){
   try{await recover(profile,false)}catch(recovery){throw new Error('Update and rollback require recovery; protected backup retained: '+recovery.message)}
   throw new Error('Update failed; previous version restored and authenticated: '+error.message);
  }
  if(initialized||await exists(journalPath))await cleanup();
  throw error;
 }finally{
  await fs.rm(snapshot,{force:true});
  if(!await exists(journalPath)&&await exists(incoming))await fs.rm(incoming,{recursive:true});
 }
}
async function main(args){
 if(process.platform!=='linux'||process.getuid()!==0)throw new Error('Privileged Linux update helper required');
 // This helper inspects archive files as ordinary bytes; Electron's virtual
 // ASAR filesystem must not reinterpret an incomplete app.asar as a package.
 process.noAsar=true;
 const [action,...values]=args;
 if(!['update','update-signed','recover'].includes(action))throw new Error('Unknown Linux update action');
 await fs.mkdir(GUARD,{recursive:true,mode:0o700});await assertProtected(GUARD);
 if(!values.includes('--locked')){
  // flock is provided by Ubuntu's base util-linux package. Keep its lock inode
  // stable across updates and crashes; neither updater nor recovery removes it.
  const lock=await fs.open(path.join(GUARD,'update.lock'),'a',0o600);await lock.close();
  const result=await checked('/usr/bin/flock',['--nonblock','--conflict-exit-code','75',path.join(GUARD,'update.lock'),process.execPath,fileURLToPath(import.meta.url),...args,'--locked'],{timeout:600000,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});
  process.stdout.write(result.stdout);return;
 }
 if(values.at(-1)!=='--locked')throw new Error('Malformed update lock invocation');values.pop();
 try{
  if(action==='update'||action==='update-signed'){
   if(await exists(journalPath))throw new Error('An interrupted update must recover before a new update');
   let release=null;
   if(action==='update-signed'){
    if(values.length!==8||!path.isAbsolute(values[2]||''))throw new Error('Explicit signed update manifest required');
    // Validate the target shape before writing its protected sequence ledger.
    validateProfile({schema:1,transaction:'0'.repeat(32),phase:'staging',identityHash:'0'.repeat(64),installation:values[0],owner:Number(values[3]),ownerHome:values[4],display:values[5],xauthority:values[6],state:values[7]});
    release=await authorizeSignedUpdate(values[0],values[2]);values[2]=release.artifact.sha256;
   }
   console.log(JSON.stringify(await update(values,release)));
  }else{
   if(values.length!==1||values[0]!==GUARD)throw new Error('Unexpected update recovery directory');
   if(!await exists(journalPath)){await cleanup();return}
   const item=await fs.lstat(journalPath);if(!item.isFile()||item.isSymbolicLink()||item.size>16384)throw new Error('Invalid update recovery journal');
   console.log(JSON.stringify(await recover(JSON.parse(await fs.readFile(journalPath,'utf8')))));
  }
 }catch(error){
  await writeJournal(path.join(GUARD,'last-recovery-error.json'),JSON.stringify({utc:new Date().toISOString(),action,error:String(error.message).slice(0,4096)}));throw error;
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)await main(process.argv.slice(2));
