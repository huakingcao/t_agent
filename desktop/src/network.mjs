import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {Supervisor} from './supervisor.mjs';
const run=promisify(execFile);
export async function privateWindowsDirectory(directory){
 const {stdout}=await run('whoami.exe',['/user','/fo','csv','/nh'],{timeout:5000,windowsHide:true});
 const sid=stdout.match(/S-1-5-[\d-]+/)?.[0];if(!sid)throw new Error('Cannot identify workstation owner SID');
 await run('icacls.exe',[directory,'/inheritance:r','/grant:r',`*${sid}:(OI)(CI)F`,'*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'],{timeout:10000,windowsHide:true});
 return sid;
}

/** App-bundled daemon and LocalAPI; no dependency on a separately installed Tailscale app. */
export class NetworkCore {
  constructor({binary,stateDirectory,platform=process.platform,supervisorFactory=options=>new Supervisor(options),bridgeRequest=null,socketPath=null,systemService=false}){
    Object.assign(this,{binary,stateDirectory,platform,supervisorFactory});
    this.bridgeRequest=bridgeRequest;
    if(systemService&&platform!=='win32'&&(platform!=='linux'||socketPath!=='/run/tars-agent-network/core.sock'))throw new Error('Product system network service attachment required');
    this.systemService=systemService;
    const ordinary=path.join(stateDirectory,'tailscaled.sock');
    this.socketDirectory=platform!=='win32'&&Buffer.byteLength(ordinary)>90?
      path.join(os.tmpdir(),'tars-net-'+createHash('sha256').update(stateDirectory).digest('hex').slice(0,20)):null;
    this.socket=platform==='win32'?'\\\\.\\pipe\\TarsAgentNetwork-'+createHash('sha256').update(stateDirectory).digest('hex').slice(0,20):
      this.socketDirectory?path.join(this.socketDirectory,'core.sock'):ordinary;
    if(systemService&&platform==='win32')this.socket='\\\\.\\pipe\\ProtectedPrefix\\Administrators\\TarsAgent\\network';
    if(socketPath!==null){
      if(platform==='win32'||!path.isAbsolute(socketPath)||Buffer.byteLength(socketPath)>100)throw new Error('Invalid system network socket');
      // System service owns the public socket parent; state and logs stay root-private.
      this.socket=socketPath;this.socketDirectory=null;
    }
    this.supervisor=null;
    this.preparing=null;this.preparedMode=null;
  }
  prepare({userspace=false}={}){
    if(this.preparing){if(this.preparedMode!==userspace)throw new Error('Network mode cannot change for a prepared core');return this.preparing;}
    this.preparedMode=userspace;
    this.preparing=this.prepareOnce(userspace).catch(error=>{this.preparing=null;this.preparedMode=null;throw error;});
    return this.preparing;
  }
  async prepareOnce(userspace){
    if(this.systemService){
      if(userspace)throw new Error('Installed service uses the system tunnel');
      await fs.access(this.binary);await this.status();
      // SCM/systemd owns lifetime and recovery. Closing the UI leaves the tunnel running.
      this.supervisor={phase:'running',start(){},stop:async()=>{}};return this.supervisor;
    }
    await fs.mkdir(this.stateDirectory,{recursive:true,mode:0o700});
    if(this.platform==='win32'&&process.platform==='win32')await privateWindowsDirectory(this.stateDirectory);
    if(this.platform!=='win32')await fs.chmod(this.stateDirectory,0o700);
    if(this.socketDirectory)await fs.mkdir(this.socketDirectory,{recursive:true,mode:0o700});
    if(this.socketDirectory)await fs.chmod(this.socketDirectory,0o700);
    await fs.access(this.binary);
    const args=['--state='+path.join(this.stateDirectory,'tailscaled.state'),'--statedir='+this.stateDirectory,'--socket='+this.socket];
    if(userspace)args.push('--tun=userspace-networking');
    // Per-user named pipes need the upstream dev-mode ACL; default mode rejects them.
    if(this.platform==='win32')args.push('--windows-mode=dev');
    if(!userspace&&this.platform==='linux')args.push('--tun=tarsagent0');
    const logs=path.join(this.stateDirectory,'logs');await fs.mkdir(logs,{recursive:true,mode:0o700});
    this.supervisor=this.supervisorFactory({name:'embedded-network',executable:this.binary,args,
      env:{...process.env,TS_LOGS_DIR:logs,TS_NO_LOGS_NO_SUPPORT:'true'},restart:true});
    return this.supervisor;
  }
  request(method,endpoint,body,ifMatch,{signal}={}){
    signal?.throwIfAborted();
    if(!['GET','POST','PATCH'].includes(method)||!['status','start','login-interactive','prefs','logout','serve-config'].includes(endpoint))throw new Error('Unsupported network request');
    if(ifMatch!==undefined&&(endpoint!=='serve-config'||method!=='POST'||typeof ifMatch!=='string'||ifMatch.length>200||/[\r\n]/.test(ifMatch)))throw new Error('Invalid network configuration version');
    if(this.platform==='win32')return this.windowsRequest(method,endpoint,body,ifMatch,{signal});
    const content=body==null?null:Buffer.from(JSON.stringify(body));
    return new Promise((resolve,reject)=>{
      const request=http.request({signal,socketPath:this.socket,path:'/localapi/v0/'+endpoint,method,headers:{Host:'local-tailscaled.sock',...ifMatch!==undefined?{'If-Match':ifMatch}:{},...content?{'Content-Type':'application/json','Content-Length':content.length}:{}}},response=>{
        let size=0;const chunks=[];response.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024){request.destroy(new Error('Network response exceeded limit'));return;}chunks.push(chunk);});
        response.on('end',()=>{if(response.statusCode<200||response.statusCode>=300)return reject(new Error('内嵌网络请求失败（'+response.statusCode+'）'));try{const text=Buffer.concat(chunks).toString(),data=text?JSON.parse(text):{};resolve(endpoint==='serve-config'&&method==='GET'?{config:data,etag:response.headers.etag||''}:data);}catch{reject(new Error('内嵌网络响应格式错误'));}});
      });
      request.setTimeout(15000,()=>request.destroy(new Error('内嵌网络请求超时')));request.on('error',()=>reject(new Error('内嵌网络核心尚未就绪')));request.end(content);
    });
  }
  async windowsRequest(method,endpoint,body,ifMatch,{signal}={}){
    if(this.bridgeRequest)return this.bridgeRequest({socket:this.socket,method,endpoint,body,ifMatch,...signal?{signal}:{}});
    const helper=path.join(path.dirname(this.binary),'tars-agent-core-bridge.exe');
    const request=JSON.stringify({Socket:this.socket,Method:method,Endpoint:endpoint,...body!=null?{Body:body}:{},...ifMatch!==undefined?{IfMatch:ifMatch}:{}});
    if(Buffer.byteLength(request)>65536)throw new Error('Private core request exceeded bounds');
    return new Promise((resolve,reject)=>{
      const child=spawn(helper,[],{signal,windowsHide:true,stdio:['pipe','pipe','ignore']});let output='',finished=false;
      const finish=(error,value)=>{if(finished)return;finished=true;clearTimeout(timer);child.kill();error?reject(error):resolve(value)};
      const timer=setTimeout(()=>finish(new Error('内嵌网络请求超时')),17000);
      child.once('error',()=>finish(new Error('安全网络管道组件不可用')));child.stdin.on('error',()=>{});
      child.stdout.on('data',data=>{output+=data;if(output.length>3*1024*1024)finish(new Error('Network response exceeded limit'))});
      child.once('close',()=>{try{const result=JSON.parse(output);if(result.error)throw new Error(result.error);if(result.status<200||result.status>=300)throw new Error('内嵌网络请求失败（'+result.status+'）');finish(null,endpoint==='serve-config'&&method==='GET'?{config:result.body,etag:result.etag||''}:result.body)}catch(error){finish(error)}});
      child.stdin.end(request);
    });
  }
  async status(options){return this.request('GET','status',undefined,undefined,options);}
  async activate(options){
    // One-shot LocalAPI bridge connections must not reset the Windows backend
    // when their owning pipe closes. This app promises unattended reachability.
    return this.request('PATCH','prefs',{WantRunning:true,WantRunningSet:true,
      ...this.systemService&&this.platform==='win32'?{ForceDaemon:true,ForceDaemonSet:true}:{}},undefined,options);
  }
  login({timeoutMs=30000,pollMs=250}={}){
    if(this.loginPromise)return this.loginPromise;
    if(!Number.isFinite(timeoutMs)||timeoutMs<1||timeoutMs>60000||!Number.isFinite(pollMs)||pollMs<1||pollMs>1000)throw new Error('Invalid login wait bounds');
    const controller=new AbortController(),signal=controller.signal;
    this.loginController=controller;this.authenticationUrl=null;
    const timer=setTimeout(()=>controller.abort(new Error('私有网络登录超时，请检查电脑时间和网络后重试')),timeoutMs);
    // Bound the whole operation, including an unresponsive bridge request. Its own
    // transport timeout still cleans up the process/socket after cancellation.
    const bounded=promise=>new Promise((resolve,reject)=>{
      const abort=()=>reject(signal.reason);
      if(signal.aborted){Promise.resolve(promise).catch(()=>{});reject(signal.reason);return;}
      signal.addEventListener('abort',abort,{once:true});
      Promise.resolve(promise).then(value=>{signal.removeEventListener('abort',abort);signal.aborted?reject(signal.reason):resolve(value)},error=>{signal.removeEventListener('abort',abort);reject(error)});
    });
    this.loginPromise=(async()=>{
      if(this.systemService&&this.platform==='win32')await bounded(this.activate({signal}));
      let status=await bounded(this.status({signal}));
      if(status.BackendState==='Running')return {loginUrl:null,alreadyConnected:true};
      await bounded(this.request('POST','start',{},undefined,{signal}));
      await bounded(this.request('POST','login-interactive',undefined,undefined,{signal}));
      for(;;){
        status=await bounded(this.status({signal}));
        if(status.BackendState==='Running')return {loginUrl:null,alreadyConnected:true};
        signal.throwIfAborted();
        if(status.AuthURL){
          const url=new URL(status.AuthURL);
          if(url.protocol!=='https:'||url.username||url.password||(url.port&&url.port!=='443')||!(url.hostname==='login.tailscale.com'||url.hostname.endsWith('.tailscale.com')))throw new Error('私有网络返回了无效的授权地址');
          this.authenticationUrl=url.href;
          return {loginUrl:url.href,alreadyConnected:false};
        }
        await bounded(delay(pollMs,undefined,{signal}));
      }
    })().finally(()=>{
      clearTimeout(timer);
      if(this.loginController===controller){this.loginController=null;this.loginPromise=null;}
    });
    return this.loginPromise;
  }
  cancelLogin(){
    this.authenticationUrl=null;
    this.loginController?.abort(new Error('私有网络登录已取消'));
  }
  async openAuthentication(value,open){
    // A stopped/replaced login must never open a stale browser authorization.
    if(!value||value!==this.authenticationUrl)throw new Error('授权请求已失效，请重新点击登录');
    this.authenticationUrl=null;
    await open(value);
    return {authenticationOpened:true};
  }
  async suspend(){
    this.cancelLogin();
    if(this.systemService)await this.request('PATCH','prefs',{WantRunning:false,WantRunningSet:true});
    else await this.stop();
  }
  async stop(){this.cancelLogin();await this.supervisor?.stop();}
}
