import {writeDurable} from './durable-state.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT } from './config.mjs';
import {Models} from './models.mjs';
export class HappyBridge {
  constructor(config, files, models=new Models(config)) { this.config=config; this.files=files; this.models=models; }
  async daemon(route,body={}) {
    let state;
    try { state=JSON.parse(await fs.readFile(path.join(this.config.happyHome,'daemon.control.json'),'utf8')); }
    catch { throw new Error('Happy 尚未配对或后台服务未启动，请先完成电脑端配对'); }
    if(!Number.isInteger(state.httpPort)||state.httpPort<1||state.httpPort>65535||!/^[a-f0-9]{64}$/.test(state.controlToken))throw new Error('Happy 后台状态无效');
    try { process.kill(state.pid,0); } catch { throw new Error('Happy 后台服务已停止'); }
    const response=await fetch(`http://127.0.0.1:${state.httpPort}${route}`,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:`Bearer ${state.controlToken}`},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
    const data=await response.json();
    if(!response.ok||data.error)throw new Error(data.error||`Happy 返回 HTTP ${response.status}`);
    return data;
  }
  async status() {
    try { const data=await this.daemon('/status'); return {connected:!!data.connected,machineId:data.machineId,cliVersion:data.cliVersion}; }
    catch(e) { return {connected:false,error:e.message}; }
  }
  async sessions() { const data=await this.daemon('/list'); return data.children||[]; }
  async catalog() {
    const saved=JSON.parse(await fs.readFile(path.join(this.config.happyHome,'sessions.json'),'utf8').catch(e=>{if(e.code==='ENOENT')return '{"sessions":{}}';throw e;}));
    const active=await this.sessions().catch(()=>[]),ids=new Set(active.map(s=>s.happySessionId));
    return Object.entries(saved.sessions||{}).map(([id,s])=>({id,directory:s.metadata?.path,agent:s.metadata?.flavor||'unknown',model:s.metadata?.currentModelCode||null,active:ids.has(id),updatedAt:s.lastAliveAt||s.savedAt||0,url:this.config.happyWebUrl+'/session/'+encodeURIComponent(id)})).sort((a,b)=>b.updatedAt-a.updatedAt);
  }
  async create(directory,prompt,requestId,selection={}) {
    await this.files.resolve(directory,true);
    if(typeof prompt!=='string'||!prompt.trim()||prompt.length>50000)throw new Error('请填写任务，最多 50000 字符');
    if(!/^[\w-]{10,100}$/.test(requestId))throw new Error('需要有效任务请求 ID');
    const ledger=path.join(this.config.state,'requests');await fs.mkdir(ledger,{recursive:true,mode:0o700});
    const record=path.join(ledger,requestId+'.json');
    try { const old=JSON.parse(await fs.readFile(record,'utf8')); if(old.result)return old.result;throw new Error('此请求已有未确认的执行结果，请检查会话列表，不要重复创建'); }
    catch(e) { if(e.code!=='ENOENT')throw e; }
    const status=await this.status();
    if(!status.connected)throw new Error('Happy 尚未连接，请先完成电脑端配对并启动后台服务');
    const selected=await this.models.select(directory,selection.model,selection.effort);
    await writeDurable(record,JSON.stringify({phase:'creating',directory,time:Date.now()}),{exclusive:true});
    const data=await this.daemon('/spawn-session',{directory,agent:'codex',modelMode:selected.model,effortLevel:selected.effort,permissionMode:'auto',environmentVariables:{HAPPY_LOCAL_CORE_ROOT:ROOT,CODEX_HOME:this.config.codexHome}});
    if(!data.success||!data.sessionId)throw new Error('Happy 未确认任务创建，请检查会话列表');
    await writeDurable(record,JSON.stringify({phase:'created',sessionId:data.sessionId}));
    try { await this.send(data.sessionId,prompt,requestId); }
    catch(e) { throw new Error(`会话已创建（${data.sessionId}），但消息发送未确认；请打开 Happy 检查，勿重新创建。${e.message}`); }
    const result={sessionId:data.sessionId,url:this.config.happyWebUrl+'/session/'+encodeURIComponent(data.sessionId),accepted:true,model:selected.model,effort:selected.effort};
    await writeDurable(record,JSON.stringify({phase:'accepted',result}));return result;
  }
  async send(id,text,localId,selection) {
    if(!/^[\w-]{8,100}$/.test(id)||typeof text!=='string'||text.length>50000)throw new Error('消息参数无效');
    const stored=JSON.parse(await fs.readFile(path.join(this.config.happyHome,'sessions.json'),'utf8')).sessions?.[id];
    if(!stored?.encryptionKey)throw new Error('此会话尚未在本机注册，请在 Happy 中发送消息');
    let mode={};if(selection){const selected=await this.models.select(stored.metadata.path,selection.model,selection.effort);mode={model:selected.model,effort:selected.effort};}
    const credentials=JSON.parse(await fs.readFile(path.join(this.config.happyHome,'access.key'),'utf8'));
    if(typeof credentials.token!=='string')throw new Error('Happy 未认证');
    const settings=JSON.parse(await fs.readFile(path.join(this.config.happyHome,'settings.json'),'utf8'));
    const server=process.env.HAPPY_SERVER_URL||settings.serverUrl||'https://api.cluster-fluster.com';
    const url=new URL(server);if(!['https:','http:'].includes(url.protocol))throw new Error('Happy 服务地址无效');
    if(url.protocol==='http:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw new Error('远程 Happy 服务必须使用 HTTPS');
    process.env.HAPPY_HOME_DIR=this.config.happyHome;
    const { encryptLocalCore }=await import('../runtime/happy/dist/types-vBOc0uFc.mjs');
    const encrypted=encryptLocalCore(new Uint8Array(Buffer.from(stored.encryptionKey,'base64')),stored.encryptionVariant,{role:'user',content:{type:'text',text},localKey:localId,meta:{sentFrom:'happy-local-core',...mode}});
    const response=await fetch(server+`/v3/sessions/${encodeURIComponent(id)}/messages`,{method:'POST',redirect:'error',headers:{Authorization:`Bearer ${credentials.token}`,'Content-Type':'application/json','X-Happy-Client':'local-core/0.1.0'},body:JSON.stringify({messages:[{content:Buffer.from(encrypted).toString('base64'),localId}]}),signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw new Error(`Happy 消息接口返回 HTTP ${response.status}`);
    return {accepted:true};
  }
  async resume(id,directory) {
    if(!/^[\w-]{8,100}$/.test(id))throw new Error('无效会话 ID');
    await this.files.resolve(directory,true);
    const status=await this.status();if(!status.connected)throw new Error('请先配对并连接 Happy 后台');
    // Explicit cold resume only. Existing desktop work must be stopped first.
    const log=await fs.open(path.join(this.config.state,'resume.log'),'a',0o600);
    const child=spawn(process.execPath,[path.join(ROOT,'runtime/happy/bin/happy.mjs'),'codex','--resume',id,'--permission-mode','auto'],{cwd:directory,detached:true,stdio:['ignore',log.fd,log.fd],env:{...process.env,HAPPY_HOME_DIR:this.config.happyHome,CODEX_HOME:this.config.codexHome,HAPPY_LOCAL_CORE_ROOT:ROOT}});
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();await log.close();
    return {requested:true,pid:child.pid,note:'已请求接续；请在 Happy 确认成功。原桌面会话应保持停止。'};
  }
}
