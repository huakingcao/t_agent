import {FramebufferPacer} from './rfb-pacing.mjs';
import {WindowsCapture} from './windows-capture.mjs';
import {findX11Session} from './x11-session.mjs';
import {sendRfbText} from './rfb-text.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomBytes,randomUUID} from 'node:crypto';
import {WebSocketServer,WebSocket} from 'ws';
const run=promisify(execFile);
export class NativeRemote {
  constructor(config,codex,desktop,{textSender=sendRfbText}={}){this.config=config;this.codex=codex;this.desktop=desktop;this.textSender=textSender;this.metrics={pacedUpdates:0};this.controllers=new Map();this.queue=Promise.resolve();this.generation=0;this.lease=null;this.child=null;this.wss=new WebSocketServer({noServer:true,maxPayload:4*1024*1024,perMessageDeflate:false});}
  async start(){
    if(this.ready)return this.ready;
    this.ready=this.boot().catch(e=>{this.ready=null;throw e;});return this.ready;
  }
  async boot(){
    this.port=this.config.vncPort??5903;
    if(!Number.isInteger(this.port)||this.port<1||this.port>65535)throw new Error('VNC 端口无效');
    if(this.config.systemCapture){
      if(typeof this.config.vncPassword!=='string'||this.config.vncPassword.length!==8)throw new Error('系统桌面采集认证无效');
      this.password=this.config.vncPassword;return;
    }
    if(process.platform==='win32'){
      if(this.config.windowsCaptureDirectory){
        this.windowsCapture=new WindowsCapture({directory:this.config.windowsCaptureDirectory,state:this.config.state,port:this.port,onExit:()=>{this.ready=null;this.invalidate()}});
        this.password=await this.windowsCapture.start();return;
      }
      if(!this.config.vncPassword&&!process.env.TARS_VNC_PASSWORD)throw new Error('Windows 需要配置仅监听本机的 VNC 服务及 vncPassword');
      this.password=this.config.vncPassword||process.env.TARS_VNC_PASSWORD;return;
    }
    if(this.config.unattendedCapture){const session=await findX11Session();this.config.desktopDisplay=session.display;this.config.desktopXauthority=session.xauthority;this.crossUserCapture=session.uid!==process.getuid();}
    if(!this.config.desktopDisplay)throw new Error('尚未配置图形桌面');
    this.password=randomBytes(6).toString('base64');
    const auth=path.join(this.config.state,'vnc-auth');
    try{await run('x11vnc',['-storepasswd',this.password,auth]);}catch{throw new Error('无法创建本机 VNC 认证文件，请检查 x11vnc 是否已安装');}await fs.chmod(auth,0o600);
    // Never expose RFB directly to the tailnet or public network.
    // Small changes must not trigger idle naps or load-based extra sleeps.
    // Keep normal polling bounded at 20 ms and retain the idle screen-blank throttle.
    const child=spawn('x11vnc',['-display',this.config.desktopDisplay,'-auth',this.config.desktopXauthority||process.env.XAUTHORITY||path.join(process.env.HOME,'.Xauthority'),...this.crossUserCapture?['-noshm']:[],'-forever','-shared','-localhost','-rfbport',String(this.port),'-rfbauth',auth,'-quiet','-wait','20','-defer','20','-nonap','-nowait_bog'],{stdio:this.config.unattendedCapture?['ignore','ignore','inherit']:'ignore'});
    this.child=child;let failure=null;child.on('error',e=>failure=e);child.on('exit',()=>{failure=new Error('本机 VNC 服务已停止');if(this.child===child){this.child=null;this.ready=null;this.invalidate();}});
    for(let n=0;n<60;n++){if(failure)throw failure;try{await new Promise((resolve,reject)=>{const socket=net.connect(this.port,'127.0.0.1');socket.once('connect',()=>{socket.destroy();resolve();});socket.once('error',reject);});return;}catch{await new Promise(r=>setTimeout(r,100));}}
    child.kill();throw new Error('本机 VNC 服务启动超时');
  }
  invalidate(){if(this.lease){this.onInvalidate?.(this.lease.key);for(const socket of this.lease.sockets)socket.close(1000,'会话已切换');this.lease=null;}}
  open({id,controllerId,seq}){
    if(typeof controllerId!=='string'||!/^[\w-]{16,80}$/.test(controllerId)||!Number.isSafeInteger(seq)||seq<1||typeof id!=='string'||id.length>80)throw new Error('远程会话参数无效');
    if(this.controllers.size>1000&&!this.controllers.has(controllerId))throw new Error('远程控制器过多');
    if(seq<=(this.controllers.get(controllerId)||0))throw new Error('会话选择已过期');
    this.controllers.set(controllerId,seq);const generation=++this.generation;this.invalidate();
    const current=()=>this.controllers.get(controllerId)===seq&&this.generation===generation;
    const operation=this.queue.then(async()=>{
      if(!current())throw new Error('会话选择已过期');
      await this.start();if(!current())throw new Error('会话选择已过期');
      if(id!=='desktop'){await this.codex.read(id);if(!current())throw new Error('会话选择已过期');
      await this.codex.call('navigate_to_codex_page',{threadId:id});if(!current())throw new Error('会话选择已过期');
      const windows=await this.desktop.call('windows');const window=windows.find(w=>/^ChatGPT$|^Codex$/.test(w.title));
      if(window)await this.desktop.call('focus',{window:window.id});}
      if(!current())throw new Error('会话选择已过期');
      const lease={id,controllerId,seq,key:randomUUID(),sockets:new Set(),expiry:Date.now()+12*3600000};this.invalidate();this.lease=lease;
      return {threadId:id,lease:lease.key,password:this.password};
    });this.queue=operation.catch(()=>{});return operation;
  }
  check(key){if(!this.lease||this.lease.key!==key||Date.now()>this.lease.expiry)throw new Error('桌面连接已过期，请重新打开所选会话');return this.lease;}
  text({lease,text}){
    if(typeof text!=='string'||!text.length||text.length>10000)throw new Error('输入文本无效');
    // Send to the same capture's current keyboard focus. Never activate a window,
    // touch the local clipboard, or assume an application's paste shortcut.
    const operation=this.queue.then(async()=>{const target=this.check(lease);await this.textSender({port:this.port,password:this.password,text,current:()=>this.lease===target&&Date.now()<target.expiry});this.check(lease);return {threadId:target.id,ok:true};});this.queue=operation.catch(()=>{});return operation;
  }
  cancel({controllerId,seq,lease}){
    // Compatibility with a lease-only close; never let an old key close a newer lease.
    if(controllerId===undefined&&seq===undefined&&typeof lease==='string'){
      if(this.lease?.key===lease)return this.cancel({controllerId:this.lease.controllerId,seq:this.lease.seq,lease});
      return {ok:true};
    }
    if(typeof controllerId!=='string'||!/^[\w-]{16,80}$/.test(controllerId)||!Number.isSafeInteger(seq)||seq<1)throw new Error('远程关闭参数无效');
    if(this.controllers.size>=1000&&!this.controllers.has(controllerId))throw new Error('远程控制器过多');
    const current=this.controllers.get(controllerId)||0;
    if(seq>=current){
      // The HTTP close may arrive before the corresponding open. Keep its tombstone.
      this.controllers.set(controllerId,seq+.5);
      if(this.lease?.controllerId===controllerId&&this.lease.seq<=seq&&(!lease||this.lease.key===lease))this.invalidate();
    }
    return {ok:true};
  }
  upgrade(req,socket,head,key,authorized){
    let lease;try{lease=this.check(key);if(!authorized())throw new Error('未认证');}catch{socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return;}
    this.wss.handleUpgrade(req,socket,head,ws=>{
      lease.sockets.add(ws);let nativeVideo=false;const pacer=new FramebufferPacer();const tcp=net.connect(this.port,'127.0.0.1');tcp.setNoDelay(true);const active=()=>this.lease===lease&&authorized()&&Date.now()<lease.expiry;
      const timer=setInterval(()=>{if(!active())ws.close(1008,'连接已过期');},15000);timer.unref();const updates=setInterval(()=>pacer.tick(data=>{tcp.write(data);this.metrics.pacedUpdates++;},active()&&!nativeVideo,!tcp.writable||tcp.writableLength>256*1024||ws.bufferedAmount>512*1024),10);updates.unref();
      ws.on('message',(data,binary)=>{if(!active())return ws.close(1008,'连接已过期');
        if(!binary){try{if(data.length>80)throw new Error();const mode=JSON.parse(data.toString());if(mode.type!=='native-video'||typeof mode.active!=='boolean')throw new Error();nativeVideo=mode.active;pacer.request=null;return;}catch{return ws.close(1008,'控制消息无效')}}if(tcp.writableLength>4*1024*1024)return ws.close(1009,'输入积压');pacer.observe(data);tcp.write(data);});
      tcp.on('data',data=>{if(!active())return ws.close(1008,'连接已过期');if(ws.readyState===WebSocket.OPEN){if(ws.bufferedAmount>8*1024*1024)return ws.close(1009,'画面积压');ws.send(data);}});
      tcp.on('error',()=>ws.close(1011,'桌面不可用'));tcp.on('close',()=>ws.close());ws.on('error',()=>tcp.destroy());ws.on('close',()=>{clearInterval(timer);clearInterval(updates);tcp.destroy();lease.sockets.delete(ws);});
    });
  }
  close(){this.invalidate();this.child?.kill();this.windowsCapture?.stop().catch(()=>{});this.wss.close();}
}
