import {app,BrowserWindow,ipcMain,shell,dialog} from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import {UpdateController} from './update-controller.mjs';
import {linuxUpdateHandoff} from './linux-update-handoff.mjs';
import {fileURLToPath} from 'node:url';
import {NetworkCore} from './network.mjs';
import {WorkstationHost} from './workstation.mjs';
import {InstalledWorkstationClient} from './installed-workstation.mjs';
import {installedRuntime} from './runtime.mjs';
import {enablePrivateServe} from './private-serve.mjs';
import {readServiceRegistration} from './service-registration.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const directory=path.dirname(fileURLToPath(import.meta.url));let window,core,host;
const prototype=process.argv.includes('--architecture-prototype');
if(process.env.TARS_DESKTOP_TEST_STATE)app.setPath('userData',process.env.TARS_DESKTOP_TEST_STATE);
if(!prototype)throw new Error('Desktop application is an unfinished architecture experiment. Explicit prototype mode required.');
if(process.platform==='linux'&&!/^:(9[5-9])$/.test(process.env.DISPLAY||''))throw new Error('Prototype UI must use an isolated test display.');
const runtimeDirectory=app.isPackaged?path.join(process.resourcesPath,'tars-runtime'):process.env.TARS_DESKTOP_TEST_RUNTIME;
const runtime=runtimeDirectory?await installedRuntime(runtimeDirectory):null;
const serviceOwner=app.isPackaged?(process.platform==='win32'?
 (await promisify(execFile)('whoami.exe',['/user','/fo','csv','/nh'],{windowsHide:true,timeout:5000})).stdout.match(/S-1-5-[\d-]+/)?.[0]:String(process.getuid())):null;
const installedService=app.isPackaged?await readServiceRegistration(process.resourcesPath,{platform:process.platform,owner:serviceOwner}):null;
function handle(channel,callback){ipcMain.handle(channel,async(event,...args)=>{
  if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)throw new Error('Untrusted desktop IPC sender');
  return callback(...args);
});}
handle('product:status',async()=>({stage:'architecture-prototype',network:core?.supervisor?.phase||'not-prepared',platform:process.platform,requiresSeparateTailscale:false}));
let updater,updaterPromise,updateUnit;
async function updates(){
 if(!updaterPromise)updaterPromise=(async()=>{
  const policy=JSON.parse(await fs.readFile(path.join(directory,'update-trust.json'),'utf8'));
  updater=new UpdateController({directory:path.join(app.getPath('userData'),'updates'),identity:{trustedKeys:policy.trustedKeys,platform:process.platform,architecture:process.arch,channel:policy.channel,currentSequence:policy.installedSequence}});
  await updater.restore();return updater;
 })().catch(error=>{updaterPromise=null;throw error});
 return updaterPromise;
}
handle('update:status',async()=>{
 const manager=await updates();let system=null;
 if(updateUnit){
  const result=await promisify(execFile)('/usr/bin/systemctl',['show',updateUnit,'--property=ActiveState,SubState,Result,ExecMainStatus'],{timeout:5000}).catch(()=>null);
  if(result)system=Object.fromEntries(result.stdout.trim().split('\n').map(line=>line.split('=',2)));
 }
 return {...manager.status(),platform:process.platform,managed:!!installedService,...system?{system}:{}};
});
handle('update:prepare',async()=>{
 const selected=await dialog.showOpenDialog(window,{title:'选择签名发布清单',properties:['openFile'],filters:[{name:'签名发布清单',extensions:['json']}]});
 if(selected.canceled)return {cancelled:true};
 const file=await fs.open(selected.filePaths[0],'r');let envelope;
 try{const stat=await file.stat();if(!stat.isFile()||stat.size>16384)throw new Error('发布清单超过大小限制');envelope=await file.readFile('utf8')}finally{await file.close()}
 return (await updates()).prepare(envelope);
});
handle('update:cancel',async()=>(await updates()).cancel());
handle('update:install',async()=>{
 if(!app.isPackaged||!installedService||process.platform!=='linux')throw new Error('此更新入口需要已托管的 Linux 安装；其他平台尚未接通');
 return (await updates()).install(async prepared=>{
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
handle('host:request',async(value)=>workstation().request(value?.method,value?.route,value?.body));
handle('host:create-task',value=>workstation().createTask(value));
handle('host:task-receipt',value=>workstation().receiptTask(value===true));
handle('network:prepare',async()=>{
  const binary=runtime?.network||process.env.TARS_NETWORK_CORE_BINARY;
  if(!binary||!path.isAbsolute(binary))throw new Error('Bundled prototype core not built');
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
handle('network:serve',async()=>{if(!core)throw new Error('先启动内嵌核心');return enablePrivateServe(core);});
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
