import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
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
  constructor({binary,stateDirectory,platform=process.platform,supervisorFactory=options=>new Supervisor(options)}){
    Object.assign(this,{binary,stateDirectory,platform,supervisorFactory});
    const ordinary=path.join(stateDirectory,'tailscaled.sock');
    this.socketDirectory=platform!=='win32'&&Buffer.byteLength(ordinary)>90?
      path.join(os.tmpdir(),'tars-net-'+createHash('sha256').update(stateDirectory).digest('hex').slice(0,20)):null;
    this.socket=platform==='win32'?'\\\\.\\pipe\\TarsAgentNetwork-'+createHash('sha256').update(stateDirectory).digest('hex').slice(0,20):
      this.socketDirectory?path.join(this.socketDirectory,'core.sock'):ordinary;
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
    await fs.mkdir(this.stateDirectory,{recursive:true,mode:0o700});
    if(this.platform==='win32'&&process.platform==='win32')await privateWindowsDirectory(this.stateDirectory);
    if(this.platform!=='win32')await fs.chmod(this.stateDirectory,0o700);
    if(this.socketDirectory)await fs.mkdir(this.socketDirectory,{recursive:true,mode:0o700});
    if(this.socketDirectory)await fs.chmod(this.socketDirectory,0o700);
    await fs.access(this.binary);
    const args=['--state='+path.join(this.stateDirectory,'tailscaled.state'),'--socket='+this.socket];
    if(userspace)args.push('--tun=userspace-networking');
    // Per-user named pipes need the upstream dev-mode ACL; default mode rejects them.
    if(this.platform==='win32')args.push('--windows-mode=dev');
    if(!userspace&&this.platform==='linux')args.push('--tun=tarsagent0');
    this.supervisor=this.supervisorFactory({name:'embedded-network',executable:this.binary,args,restart:true});
    return this.supervisor;
  }
  request(method,endpoint,body){
    if(!['GET','POST','PATCH'].includes(method)||!['status','start','login-interactive','prefs','logout'].includes(endpoint))throw new Error('Unsupported network request');
    const content=body==null?null:Buffer.from(JSON.stringify(body));
    return new Promise((resolve,reject)=>{
      const request=http.request({socketPath:this.socket,path:'/localapi/v0/'+endpoint,method,headers:{Host:'local-tailscaled.sock',...content?{'Content-Type':'application/json','Content-Length':content.length}:{}}},response=>{
        let size=0;const chunks=[];response.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024){request.destroy(new Error('Network response exceeded limit'));return;}chunks.push(chunk);});
        response.on('end',()=>{if(response.statusCode<200||response.statusCode>=300)return reject(new Error('内嵌网络请求失败（'+response.statusCode+'）'));try{const text=Buffer.concat(chunks).toString();resolve(text?JSON.parse(text):{});}catch{reject(new Error('内嵌网络响应格式错误'));}});
      });
      request.setTimeout(15000,()=>request.destroy(new Error('内嵌网络请求超时')));request.on('error',()=>reject(new Error('内嵌网络核心尚未就绪')));request.end(content);
    });
  }
  async status(){return this.request('GET','status');}
  async login(){await this.request('POST','start',{});return this.request('POST','login-interactive');}
  async stop(){await this.supervisor?.stop();}
}
