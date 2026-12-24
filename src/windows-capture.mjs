import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {spawn,execFile} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {promisify} from 'node:util';
const run=promisify(execFile);

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function listening(port){
 return new Promise(resolve=>{
  const socket=net.connect({host:'127.0.0.1',port});
  const finish=value=>{socket.destroy();resolve(value)};
  socket.setTimeout(300,()=>finish(false));socket.once('connect',()=>finish(true));socket.once('error',()=>finish(false));
 });
}

/** Product-owned, unprivileged interactive-session capture; never installs a VNC service. */
export class WindowsCapture {
 constructor({directory,state,port,onExit=()=>{},spawnProcess=spawn,portListening=listening}){
  if(!path.isAbsolute(directory||'')||!path.isAbsolute(state||'')||!Number.isInteger(port)||port<1024||port>65535)throw new Error('Windows capture configuration invalid');
  Object.assign(this,{directory,state,port,onExit,spawnProcess,portListening});this.child=null;this.stopping=false;
 }
 async start(){
  if(this.child)throw new Error('Windows capture already running');
  if(await this.portListening(this.port))throw new Error('桌面采集端口已被其他程序占用，请修改端口后重试');
  this.stopping=false;
  const directory=path.join(this.state,'windows-capture');await fs.mkdir(directory,{recursive:true,mode:0o700});
  if(process.platform==='win32'){
   const owner=(await run('whoami.exe',['/user','/fo','csv','/nh'],{windowsHide:true,timeout:5000})).stdout.match(/S-1-5-[\d-]+/)?.[0];
   if(!owner)throw new Error('无法确认桌面采集身份');
   await run('icacls.exe',[directory,'/inheritance:r','/grant:r',`*${owner}:(OI)(CI)F`,'*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'],{windowsHide:true,timeout:10000});
  }
  const ini=path.join(directory,'private.ini'),password=randomBytes(6).toString('base64');
  // State inherits the workstation's private Windows ACL. All RFB traffic stays on loopback.
  await fs.writeFile(ini,'[admin]\r\nUseRegistry=0\r\nLoopbackOnly=1\r\nAllowLoopback=1\r\nHTTPConnect=0\r\nAuthRequired=1\r\nSocketConnect=1\r\nAutoPortSelect=0\r\nPortNumber='+this.port+'\r\nQuerySetting=2\r\nQueryTimeout=0\r\nDisableTrayIcon=1\r\nAllowProperties=0\r\nAllowEditClients=0\r\nAllowShutdown=0\r\n', {mode:0o600});
  const helper=this.spawnProcess(path.join(this.directory,'setpasswd.exe'),['--stdin'],{cwd:directory,windowsHide:true,env:{...process.env,TARS_CAPTURE_INI:ini},stdio:['pipe','ignore','ignore']});
  try{
   await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{helper.kill();reject(new Error('桌面采集认证准备超时'))},5000);
    const done=error=>{clearTimeout(timer);error?reject(error):resolve()};
    helper.once('error',()=>done(new Error('桌面采集认证组件无法启动')));
    helper.once('exit',code=>done(code===0?null:new Error('桌面采集认证准备失败')));
    helper.stdin.on('error',()=>{});helper.stdin.end(password+'\n');
   });
   if(this.stopping)throw new Error('桌面采集已取消');
   const child=this.spawnProcess(path.join(this.directory,'winvnc.exe'),['-config',ini,'-multi','-run'],{cwd:directory,windowsHide:true,stdio:'ignore'});
   this.child=child;let failure=null;
   child.once('error',()=>{failure=new Error('桌面采集组件无法启动')});
   child.once('exit',()=>{failure=new Error('桌面采集已停止');if(this.child===child)this.child=null;if(!this.stopping)this.onExit()});
   for(let attempt=0;attempt<80;attempt++){
    if(this.stopping)throw new Error('桌面采集已取消');if(failure)throw failure;
    if(await this.portListening(this.port))return password;
    await pause(100);
   }
   throw new Error('桌面采集启动超时');
  }catch(error){await this.stop();throw error}
 }
 async stop(){
  this.stopping=true;const child=this.child;this.child=null;if(!child)return;
  await new Promise(resolve=>{
   const timer=setTimeout(()=>{child.kill();resolve()},2000);timer.unref();
   child.once('exit',()=>{clearTimeout(timer);resolve()});child.kill();
  });
 }
}
