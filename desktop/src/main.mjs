import {app,BrowserWindow,ipcMain,shell,dialog,clipboard} from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import {graphicalSession} from './graphical-session.mjs';
import {randomBytes} from 'node:crypto';
import {UpdateController} from './update-controller.mjs';
import {linuxUpdateHandoff} from './linux-update-handoff.mjs';
import {windowsUpdateHandoff,windowsUpdateReceiptPath,parseWindowsUpdateReceipt} from './windows-update-handoff.mjs';
import {fileURLToPath} from 'node:url';
import {NetworkCore} from './network.mjs';
import {WorkstationHost} from './workstation.mjs';
import {InstalledWorkstationClient} from './installed-workstation.mjs';
import {installedRuntime} from './runtime.mjs';
import {enablePrivateServe} from './private-serve.mjs';
import {readServiceRegistration} from './service-registration.mjs';
import {validateDesktopLaunch} from './launch-policy.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const directory=path.dirname(fileURLToPath(import.meta.url));let window,core,host;
app.setName('HkAagent');
// Keep the previous desktop profile after the product display-name upgrade.
app.setPath('userData',path.join(app.getPath('appData'),'Tars Agent'));
if(process.env.TARS_DESKTOP_TEST_STATE)app.setPath('userData',process.env.TARS_DESKTOP_TEST_STATE);
validateDesktopLaunch({packaged:app.isPackaged,argv:process.argv,platform:process.platform,display:process.env.DISPLAY});
const runtimeDirectory=app.isPackaged?path.join(process.resourcesPath,'tars-runtime'):process.env.TARS_DESKTOP_TEST_RUNTIME;
const runtime=runtimeDirectory?await installedRuntime(runtimeDirectory):null;
const serviceOwner=app.isPackaged?(process.platform==='win32'?
 (await promisify(execFile)('whoami.exe',['/user','/fo','csv','/nh'],{windowsHide:true,timeout:5000})).stdout.match(/S-1-5-[\d-]+/)?.[0]:String(process.getuid())):null;
const installedService=app.isPackaged?await readServiceRegistration(process.resourcesPath,{platform:process.platform,owner:serviceOwner}):null;
// A graphical login may use a new display number or a new authority file.
// Publish the current user's actual session to the independently managed user service.
if(installedService&&process.platform==='linux'){
 const manager=process.env.DISPLAY?'':(await promisify(execFile)('systemctl',['--user','show-environment'],{timeout:10000})).stdout;
 const {display,authority}=graphicalSession(process.env,os.homedir(),manager);
 process.env.DISPLAY=display;process.env.XAUTHORITY=authority;
 await promisify(execFile)('systemctl',['--user','set-environment','DISPLAY='+display,'XAUTHORITY='+authority],{timeout:10000});
 await promisify(execFile)('systemctl',['--user','reset-failed','tars-agent-workstation.service'],{timeout:10000});
 await promisify(execFile)('systemctl',['--user','restart','tars-agent-workstation.service'],{timeout:30000});
}
function handle(channel,callback){ipcMain.handle(channel,async(event,...args)=>{
  if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)throw new Error('Untrusted desktop IPC sender');
  return callback(...args);
});}
handle('product:status',async()=>({stage:app.isPackaged?'installed':'development',network:core?.supervisor?.phase||'not-prepared',platform:process.platform,requiresSeparateTailscale:false}));
let updater,updaterPromise,updateUnit;
const activeHandoffFile=()=>path.join(app.getPath('userData'),'updates','active-handoff.json');
async function updates(){
 if(!updaterPromise)updaterPromise=(async()=>{
  const policy=JSON.parse(await fs.readFile(path.join(directory,'update-trust.json'),'utf8'));
  updater=new UpdateController({directory:path.join(app.getPath('userData'),'updates'),identity:{trustedKeys:policy.trustedKeys,platform:process.platform,architecture:process.arch,channel:policy.channel,currentSequence:policy.installedSequence}});
  await updater.restore();
  if(process.platform==='win32'){
   const file=await fs.open(activeHandoffFile(),'r').catch(error=>{if(error.code!=='ENOENT')throw error;return null});
   if(file)try{
    if((await file.stat()).size>4096)throw new Error('Active handoff identity exceeds limit');
    const value=JSON.parse(await file.readFile('utf8'));
    if(value.schema!==1||!/^TarsAgentUpdate-[a-f0-9]{24}$/.test(value.task||'')||!Number.isSafeInteger(value.sequence))throw new Error('Invalid active handoff identity');
    if(value.sequence<=policy.installedSequence)await fs.rm(activeHandoffFile(),{force:true});
    else if(updater.prepared?.release.sequence===value.sequence){updateUnit=value.task;updater.resumeInstall()}
    else throw new Error('系统更新交接尚未确认，缓存与签名版本不一致，请先检查电脑服务');
   }finally{await file.close()}
  }
  return updater;
 })().catch(error=>{updaterPromise=null;throw error});
 return updaterPromise;
}
handle('update:status',async()=>{
 const manager=await updates();let system=null;
 if(updateUnit&&process.platform==='linux'){
  const result=await promisify(execFile)('/usr/bin/systemctl',['show',updateUnit,'--property=ActiveState,SubState,Result,ExecMainStatus'],{timeout:5000}).catch(()=>null);
  if(result)system=Object.fromEntries(result.stdout.trim().split('\n').map(line=>line.split('=',2)));
 }
 if(updateUnit&&process.platform==='win32'){
  const file=await fs.open(windowsUpdateReceiptPath(process.env.ProgramData,updateUnit),'r').catch(()=>null);
  if(file)try{
   if((await file.stat()).size>4096)throw new Error('System update receipt exceeds limit');
   system=parseWindowsUpdateReceipt(await file.readFile('utf8'),updateUnit);
  }finally{await file.close()}
 }
 if(process.platform==='win32'&&['completed','failed'].includes(system?.phase)){
  if(manager.status().phase==='prepared')manager.resumeInstall();
  manager.observeInstallation(system);await fs.rm(activeHandoffFile(),{force:true});updateUnit=null;
 }
 const status=manager.status();
 return {...status,platform:process.platform,managed:!!installedService,...system?{system}:{},
  ...process.platform==='win32'&&updateUnit?{phase:'installing'}:{},
  ...['queued','installing'].includes(system?.phase)?{phase:'installing'}:{},
  ...system?.phase==='failed'?{error:system.message}:{}};
});
handle('update:prepare',async()=>{
 await updates();if(process.platform==='win32'&&updateUnit)throw new Error('已有系统更新交接尚未确认，请先读取更新状态');
 const selected=await dialog.showOpenDialog(window,{title:'选择签名发布清单',properties:['openFile'],filters:[{name:'签名发布清单',extensions:['json']}]});
 if(selected.canceled)return {cancelled:true};
 const file=await fs.open(selected.filePaths[0],'r');let envelope;
 try{const stat=await file.stat();if(!stat.isFile()||stat.size>16384)throw new Error('发布清单超过大小限制');envelope=await file.readFile('utf8')}finally{await file.close()}
 return (await updates()).prepare(envelope);
});
handle('update:cancel',async()=>(await updates()).cancel());
handle('update:install',async()=>{
 if(!app.isPackaged||!installedService||!['linux','win32'].includes(process.platform))throw new Error('此更新入口需要已托管的电脑安装');
 await updates();if(process.platform==='win32'&&updateUnit)throw new Error('已有系统更新交接尚未确认，请先读取更新状态');
 return (await updates()).install(async prepared=>{
  if(process.platform==='win32'){
   const plan=windowsUpdateHandoff({installation:path.dirname(process.execPath),archive:prepared.archive,manifest:prepared.manifest,
    state:installedService.workstationState,owner:serviceOwner,programFiles:process.env.ProgramFiles,systemRoot:process.env.SystemRoot});
   const temporary=activeHandoffFile()+'.'+randomBytes(12).toString('hex')+'.tmp';let file;
   try{file=await fs.open(temporary,'wx',0o600);await file.writeFile(JSON.stringify({schema:1,task:plan.task,sequence:prepared.release.sequence}));await file.sync();await file.close();file=null;await fs.rename(temporary,activeHandoffFile())}
   finally{await file?.close();await fs.rm(temporary,{force:true})}
   updateUnit=plan.task;
   const result=await promisify(execFile)(plan.command,plan.args,{windowsHide:true,timeout:120000,maxBuffer:32768});
   const acknowledgment=JSON.parse(result.stdout);
   if(acknowledgment.cancelled===true){await fs.rm(activeHandoffFile(),{force:true});updateUnit=null;throw new Error('已取消系统更新授权，已准备的更新仍保留')}
   if(acknowledgment.scheduled!==true||acknowledgment.task!==plan.task)throw new Error('系统交接回执尚未确认，请查看更新状态');
   return;
  }
  const plan=linuxUpdateHandoff({installation:path.dirname(process.execPath),archive:prepared.archive,manifest:prepared.manifest,
   owner:process.getuid(),ownerHome:os.homedir(),display:process.env.DISPLAY,xauthority:process.env.XAUTHORITY||path.join(os.homedir(),'.Xauthority'),state:installedService.workstationState});
  await promisify(execFile)(plan.command,plan.args,{timeout:120000,maxBuffer:32768});updateUnit=plan.unit;
 });
});

const workstation=()=>host ||= new (installedService?InstalledWorkstationClient:WorkstationHost)({root:runtime?.root||path.resolve(directory,'../..'),stateDirectory:installedService?.workstationState||path.join(app.getPath('userData'),'workstation'),
 ...(runtime?{runtimeDefaults:{mediaPython:runtime.python,mediaDirectory:runtime.mediaDirectory,browserExecutable:runtime.browser,windowsCaptureDirectory:runtime.windowsCaptureDirectory}}:{}),
 ...(process.env.TARS_DESKTOP_TEST_PORT?{port:Number(process.env.TARS_DESKTOP_TEST_PORT)}:{})});
handle('host:start',()=>workstation().start());
handle('host:stop',()=>workstation().stop());
handle('host:restart',()=>workstation().restart());
handle('host:status',()=>workstation().status());
handle('host:configure',async(value)=>workstation().configure(value));
handle('host:pairing',()=>workstation().pairingKey());
handle('host:copy-pairing',async()=>{const key=await workstation().pairingKey();if(!/^[a-f0-9]{64}$/.test(key))throw new Error('电脑配对身份无效');clipboard.writeText(key);return {copied:true};});
handle('host:request',async(value)=>workstation().request(value?.method,value?.route,value?.body));
handle('host:create-task',value=>workstation().createTask(value));
handle('host:task-receipt',value=>workstation().receiptTask(value===true));
handle('network:prepare',async()=>{
  const binary=runtime?.network||process.env.TARS_NETWORK_CORE_BINARY;
  if(!binary||!path.isAbsolute(binary))throw new Error('Bundled network core is unavailable');
  if(!core){
    let systemService=!!installedService;
    if(process.platform==='win32'&&runtime&&!installedService){
      const result=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$s=Get-CimInstance Win32_Service -Filter \"Name='TarsAgentNetwork'\";if($s){$s.PathName}"],{windowsHide:true,timeout:10000});
      const installed=result.stdout.trim().replace(/^"|"$/g,'');
      if(installed&&installed.toLowerCase()!==binary.toLowerCase())throw new Error('当前网络服务来自另一安装位置，请先完成升级或卸载');
      systemService=!!installed;
    }
    core=new NetworkCore({binary,stateDirectory:path.join(app.getPath('userData'),'private-network-prototype'),systemService,
      ...(installedService?.socketPath?{socketPath:installedService.socketPath}:{})});
  }
  await core.prepare({userspace:!core.systemService});core.supervisor.start();
  if(core.systemService)await core.activate();
  const deadline=Date.now()+15000;
  while(Date.now()<deadline&&!['stopped','failed'].includes(core.supervisor.phase)){
    try{const status=await core.status();if(status.BackendState)return {phase:core.supervisor.phase,backend:status.BackendState}}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw new Error('内嵌网络尚未就绪，请查看服务状态后重试');
});
handle('network:status',async()=>{if(!core)throw new Error('先启动内嵌核心');return core.status();});
handle('network:login',async()=>{if(!core)throw new Error('先启动内嵌核心');return core.login();});
handle('network:stop',async()=>{
 await core?.suspend();
 return {phase:'stopped',managedExternally:!!core?.systemService};
});
handle('network:serve',async()=>{if(!core)throw new Error('先启动内嵌核心');return enablePrivateServe(core,installedService?.systemDesktop?{workstationPort:3191,recoveryPort:3191,powerPort:3192}:undefined);});
handle('network:open-auth',async(value)=>{if(!core)throw new Error('先启动内嵌核心');return core.openAuthentication(value,url=>shell.openExternal(url));});
app.whenReady().then(()=>{
  window=new BrowserWindow({width:1180,height:820,show:false,webPreferences:{preload:path.join(directory,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',event=>event.preventDefault());
  window.loadFile(path.join(directory,'../ui/index.html'));window.once('ready-to-show',()=>window.show());
});
let quitting=false;
app.on('before-quit',event=>{if(quitting)return;event.preventDefault();quitting=true;Promise.allSettled([core?.stop(),host?.managedExternally?undefined:host?.stop()]).finally(()=>app.quit());});
app.on('window-all-closed',()=>app.quit());
