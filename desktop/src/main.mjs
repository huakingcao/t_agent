import {app,BrowserWindow,ipcMain,shell} from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {NetworkCore} from './network.mjs';
const directory=path.dirname(fileURLToPath(import.meta.url));let window,core;
const prototype=process.argv.includes('--architecture-prototype');
if(process.env.TARS_DESKTOP_TEST_STATE)app.setPath('userData',process.env.TARS_DESKTOP_TEST_STATE);
if(!prototype)throw new Error('Desktop application is an unfinished architecture experiment. Explicit prototype mode required.');
if(process.platform==='linux'&&!/^:(9[5-9])$/.test(process.env.DISPLAY||''))throw new Error('Prototype UI must use an isolated test display.');
function handle(channel,callback){ipcMain.handle(channel,async(event,...args)=>{
  if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)throw new Error('Untrusted desktop IPC sender');
  return callback(...args);
});}
handle('product:status',async()=>({stage:'architecture-prototype',network:core?.supervisor?.phase||'not-prepared',platform:process.platform,requiresSeparateTailscale:false}));
handle('network:prepare',async()=>{
  const binary=process.env.TARS_NETWORK_CORE_BINARY;
  if(!binary||!path.isAbsolute(binary))throw new Error('Bundled prototype core not built');
  core ||= new NetworkCore({binary,stateDirectory:path.join(app.getPath('userData'),'private-network-prototype')});
  await core.prepare({userspace:true});core.supervisor.start();return {phase:core.supervisor.phase};
});
handle('network:status',async()=>{if(!core)throw new Error('先启动内嵌核心');return core.status();});
handle('network:login',async()=>{if(!core)throw new Error('先启动内嵌核心');await core.login();const status=await core.status();return {loginUrl:status.AuthURL||null};});
handle('network:stop',async()=>{await core?.stop();return {phase:'stopped'};});
handle('network:open-auth',async(value)=>{const url=new URL(value);if(url.protocol!=='https:'||!(url.hostname==='login.tailscale.com'||url.hostname.endsWith('.tailscale.com')))throw new Error('Invalid authentication URL');await shell.openExternal(url.href);});
app.whenReady().then(()=>{
  window=new BrowserWindow({width:1180,height:820,show:false,webPreferences:{preload:path.join(directory,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',event=>event.preventDefault());
  window.loadFile(path.join(directory,'../ui/index.html'));window.once('ready-to-show',()=>window.show());
});
let quitting=false;
app.on('before-quit',event=>{if(quitting)return;event.preventDefault();quitting=true;Promise.resolve(core?.stop()).finally(()=>app.quit());});
app.on('window-all-closed',()=>app.quit());
