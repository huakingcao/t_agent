import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {Supervisor} from './supervisor.mjs';
import {privateWindowsDirectory} from './network.mjs';

const MAX_RESPONSE=2*1024*1024;
const readable=/^api\/(health|status|codex\/threads|codex\/thread\/[\w-]+|models|tasks\/receipt)(\?[^#]*)?$/;
const writable=new Set(['api/tasks','api/tasks/release','api/directories','api/codex/message']);

/** Same original Codex adapter, separate app-owned daemon identity and bounded UI RPC. */
export class WorkstationHost {
 constructor({root,stateDirectory,nodeExecutable=process.execPath,port=3188,platform=process.platform,supervisorFactory=options=>new Supervisor(options),runtimeDefaults={}}){
  if(!path.isAbsolute(root)||!path.isAbsolute(stateDirectory))throw new Error('Absolute installation paths required');
  if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid workstation port');
  Object.assign(this,{root,stateDirectory,nodeExecutable,port,platform,supervisorFactory,runtimeDefaults});
  this.supervisor=null;this.preparing=null;this.config=null;this.token=null;this.stopping=false;
  this.pendingTask=null;this.creating=null;
 }
 async prepare(){
  if(!this.preparing)this.preparing=this.prepareOnce().catch(error=>{this.preparing=null;throw error});
  return this.preparing;
 }
 async writeState(file,data,options){
  // Both source checkouts and installed companions load the shared store from
  // their validated adapter root; there is only one persistence implementation.
  this.stateStore ||= import(pathToFileURL(path.join(this.root,'src/durable-state.mjs')));
  return (await this.stateStore).writeDurable(file,data,options);
 }
 async prepareOnce(){
  await fs.mkdir(this.stateDirectory,{recursive:true,mode:0o700});
  if(this.platform==='win32'&&process.platform==='win32')await privateWindowsDirectory(this.stateDirectory);
  else if(this.platform!=='win32')await fs.chmod(this.stateDirectory,0o700);
  const file=path.join(this.stateDirectory,'workstation.json');
  try{this.config=JSON.parse(await fs.readFile(file,'utf8'))}catch(error){
   if(error.code!=='ENOENT')throw new Error('电脑服务配置损坏，原配置保留；请修复后启动');
   let existing={};try{existing=JSON.parse(await fs.readFile(path.join(this.root,'config.json'),'utf8'))}catch(error){if(error.code!=='ENOENT')throw new Error('现有工作台配置损坏，原配置保留');}
   // Reuse only execution metadata. Never copy a pairing key, VPN state or model credentials.
   const execution={};for(const name of ['codexHome','codexExecutable','codexAppSocket','codexAppContextThreadId'])if(typeof existing[name]==='string')execution[name]=existing[name];
   this.config={...execution,host:'127.0.0.1',port:this.port,roots:Array.isArray(existing.roots)&&existing.roots.length?existing.roots:[os.homedir()],desktopDisplay:this.platform==='win32'?'windows':process.env.DISPLAY||null};
   await this.writeState(file,JSON.stringify(this.config),{exclusive:true});
  }
  this.validateConfig(this.config);
  // Pairing and project settings persist, but an Xorg login's display identity does not.
  if(this.platform==='linux'&&/^:\d+(?:\.\d+)?$/.test(process.env.DISPLAY||'')){
   this.config={...this.config,desktopDisplay:process.env.DISPLAY,desktopXauthority:process.env.XAUTHORITY||path.join(os.homedir(),'.Xauthority')};
   await this.writeState(file,JSON.stringify(this.config));
  }
  // Installed runtime paths move on upgrade; execution identity, directories and receipts stay in userData.
  if(this.runtimeDefaults.mediaPython){
   if(!path.isAbsolute(this.runtimeDefaults.mediaPython)||!path.isAbsolute(this.runtimeDefaults.mediaDirectory))throw new Error('Invalid bundled media runtime paths');
   await fs.access(this.runtimeDefaults.mediaPython);await fs.access(path.join(this.runtimeDefaults.mediaDirectory,'host.py'));
   this.config={...this.config,mediaPython:this.runtimeDefaults.mediaPython,pythonExecutable:this.runtimeDefaults.mediaPython,mediaDirectory:this.runtimeDefaults.mediaDirectory};
   if(this.runtimeDefaults.browserExecutable){await fs.access(this.runtimeDefaults.browserExecutable);this.config.browserExecutable=this.runtimeDefaults.browserExecutable;}
   if(this.runtimeDefaults.windowsCaptureDirectory){await fs.access(path.join(this.runtimeDefaults.windowsCaptureDirectory,'winvnc.exe'));await fs.access(path.join(this.runtimeDefaults.windowsCaptureDirectory,'setpasswd.exe'));this.config.windowsCaptureDirectory=this.runtimeDefaults.windowsCaptureDirectory;}
   await this.writeState(file,JSON.stringify(this.config));
  }
  const identity=path.join(this.stateDirectory,'access-token');
  try{this.token=(await fs.readFile(identity,'utf8')).trim()}catch(error){if(error.code!=='ENOENT')throw error;this.token=randomBytes(32).toString('hex');await this.writeState(identity,this.token,{exclusive:true});}
  if(!/^[a-f0-9]{64}$/.test(this.token))throw new Error('电脑配对身份损坏；原文件保留');
  try{this.pendingTask=JSON.parse(await fs.readFile(path.join(this.stateDirectory,'task-pending.json'),'utf8'));if(this.pendingTask!==null&&(!this.pendingTask.requestId||typeof this.pendingTask.prompt!=='string'))throw new Error('invalid');}
  catch(error){if(error.code!=='ENOENT')throw new Error('原任务回执记录损坏，原文件保留；请先恢复记录');}
  await fs.writeFile(path.join(this.stateDirectory,'delivery-hold'),'New product acceptance pending\n',{mode:0o600});
  this.supervisor=this.supervisorFactory({name:'workstation-adapter',executable:this.nodeExecutable,args:[path.join(this.root,'src/server.mjs')],
   env:{...process.env,ELECTRON_RUN_AS_NODE:'1',TARS_AGENT_STATE_DIR:this.stateDirectory,TARS_AGENT_CONFIG_FILE:file},restart:true});
  return this.supervisor;
 }
 validateConfig(config){
  if(!config||config.host!=='127.0.0.1'||config.port!==this.port||!Array.isArray(config.roots)||config.roots.length<1||config.roots.length>20||config.roots.some(value=>typeof value!=='string'||!path.isAbsolute(value)))throw new Error('电脑服务配置无效');
 }
 async configure({directory,mediaPython,display,codexContext}={}){
  await this.prepare();
  if(this.supervisor.phase!=='stopped')throw new Error('请先停止电脑服务再修改配置');
  const next={...this.config};
  if(directory!=null){if(typeof directory!=='string'||!path.isAbsolute(directory)||(await fs.stat(directory)).isDirectory()!==true)throw new Error('请选择存在的工作目录');next.roots=[directory];}
  if(mediaPython!=null){if(typeof mediaPython!=='string'||!path.isAbsolute(mediaPython)||!(await fs.stat(mediaPython)).isFile())throw new Error('媒体运行时不可用');next.mediaPython=mediaPython;}
  if(display!=null){if(this.platform==='linux'&&!/^:\d+(?:\.\d+)?$/.test(display))throw new Error('图形会话标识无效');next.desktopDisplay=display;}
  if(codexContext!=null){if(typeof codexContext!=='string'||!/^\w[\w-]{7,99}$/.test(codexContext))throw new Error('请输入有效的本机 Codex 工作上下文 ID');next.codexAppContextThreadId=codexContext;}
  this.validateConfig(next);
  const file=path.join(this.stateDirectory,'workstation.json');await this.writeState(file,JSON.stringify(next));this.config=next;
  return this.publicConfig();
 }
 publicConfig(){return {port:this.port,directories:this.config?.roots||[],display:this.config?.desktopDisplay||null,mediaConfigured:!!this.config?.mediaPython,codexContext:this.config?.codexAppContextThreadId||null,codexConfigured:!!this.config?.codexAppContextThreadId};}
 async health(){
  const result=await this.request('GET','api/health');
  // Public health can belong to a stale or different process occupying the port.
  // Require this profile's authenticated endpoint before reporting a usable host.
  await this.request('GET','api/tasks/receipt?requestId=companion-readiness-check');
  return result;
 }
 async start(){await this.prepare();this.stopping=false;this.supervisor.start();const deadline=Date.now()+15000;
  while(Date.now()<deadline&&!this.stopping){if(this.supervisor.phase==='failed')break;try{if((await this.health()).ok===true)return this.status()}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
  throw new Error('电脑工作服务未就绪，请查看连接状态后重试');
 }
 async stop(){this.stopping=true;await this.supervisor?.stop();return this.status();}
 async restart(){await this.stop();return this.start();}
 status(){return {phase:this.supervisor?.phase||'not-prepared',endpoint:`http://127.0.0.1:${this.port}/`,...this.publicConfig()};}
 pairingKey(){if(!this.token)throw new Error('请先准备电脑服务');return this.token;}
 async savePending(value){const file=path.join(this.stateDirectory,'task-pending.json');await this.writeState(file,JSON.stringify(value));this.pendingTask=value;}
 async createTask(values){
  await this.prepare();
  if(this.creating)throw new Error('原任务正在提交，请等待回执');
  if(this.pendingTask)throw new Error('原任务结果未确认，请先查询原回执');
  if(!values||typeof values.directory!=='string'||typeof values.prompt!=='string'||!values.prompt.trim()||values.prompt.length>120000||typeof values.model!=='string'||!values.model||typeof values.effort!=='string')throw new Error('请完整填写工作目录、模型和任务');
  const pending={directory:values.directory,prompt:values.prompt,model:values.model,effort:values.effort,requestId:randomBytes(20).toString('hex')};
  this.creating=(async()=>{await this.savePending(pending);
   try{const accepted=await this.request('POST','api/tasks',pending);if(typeof accepted.threadId!=='string'||!accepted.threadId||accepted.accepted===false)throw new Error('电脑未返回完整任务回执');await this.savePending(null);return accepted;}
   catch(error){if(error.taskNotStarted===true)await this.savePending(null);throw error;}
  })().finally(()=>this.creating=null);return this.creating;
 }
 async receiptTask(release=false){
  await this.prepare();
  if(this.creating)throw new Error('原任务仍在提交');
  if(!this.pendingTask)return {found:false,pending:false};
  const id=this.pendingTask.requestId;
  const receipt=await this.request('GET','api/tasks/receipt?requestId='+encodeURIComponent(id));
  if(receipt.result?.threadId){await this.savePending(null);return receipt;}
  if(release){const result=await this.request('POST','api/tasks/release',{requestId:id});if(result.released===true)await this.savePending(null);return result;}
  return {...receipt,pending:true};
 }
 async request(method,route,body){
  if(method==='GET'?!readable.test(route):method!=='POST'||!writable.has(route))throw new Error('Unsupported workstation UI request');
  if(!this.token)throw new Error('请先启动电脑服务');
  const content=body==null?undefined:JSON.stringify(body);if(content&&Buffer.byteLength(content)>256*1024)throw new Error('任务输入超过限制');
  const response=await fetch(`http://127.0.0.1:${this.port}/${route}`,{method,headers:{Authorization:'Bearer '+this.token,...content?{'Content-Type':'application/json'}:{}},body:content,signal:AbortSignal.timeout(route==='api/health'||route.startsWith('api/tasks/receipt?requestId=companion-readiness-')?1500:60000)});
  const reader=response.body.getReader();let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_RESPONSE)throw new Error('电脑服务响应超过界面读取上限');chunks.push(Buffer.from(value));}}catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
  let data;try{data=JSON.parse(Buffer.concat(chunks).toString())}catch{throw new Error('电脑服务返回格式错误');}
  if(!response.ok){const error=new Error(data.error||'电脑服务请求失败');error.taskNotStarted=data.taskNotStarted===true;throw error;}return data;
 }
}
