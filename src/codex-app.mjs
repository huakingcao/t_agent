import {writeDurable} from './durable-state.mjs';
import net from 'node:net';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ThreadHistory,isLocalHistoryCursor,mobileHistory} from './thread-history.mjs';

const allowed=new Set(['list_threads','list_archived_threads','read_thread','wait_threads','list_projects','create_thread','send_message_to_thread','navigate_to_codex_page']);
export function withinProject(directory,parent,pathApi=path){const relative=pathApi.relative(parent,directory);return !pathApi.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+pathApi.sep);}
export function pipeRequest(socketPath,method,params,timeout=25000){
  return new Promise((resolve,reject)=>{
    const socket=net.createConnection(socketPath);let buffer=Buffer.alloc(0),finished=false;
    const finish=(error,result)=>{if(finished)return;finished=true;clearTimeout(timer);socket.destroy();error?reject(error):resolve(result);};
    const timer=setTimeout(()=>finish(new Error('桌面 Codex 接口响应超时，请检查会话状态，不要重复提交')),timeout);
    socket.once('error',error=>finish(error));socket.once('close',()=>{if(!finished)finish(new Error('桌面 Codex 连接已断开'));});
    socket.once('connect',()=>{const payload=Buffer.from(JSON.stringify({id:1,jsonrpc:'2.0',method,params}));const header=Buffer.alloc(4);header.writeUInt32LE(payload.length);socket.write(Buffer.concat([header,payload]));});
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);if(buffer.length<4)return;const length=buffer.readUInt32LE(0);
      if(length>8*1024*1024){finish(new Error('桌面对话过大，请减少读取的轮数'));return;}
      if(buffer.length<length+4)return;let response;try{response=JSON.parse(buffer.subarray(4,4+length));}catch{finish(new Error('桌面 Codex 返回格式错误'));return;}
      response.error?finish(new Error(response.error.message)):finish(null,response.result);
    });
  });
}

export class CodexApp {
  constructor(config,models,transport=pipeRequest){this.config=config;this.models=models;this.transport=transport;this.history=new ThreadHistory(config);}
  async socket(){
    if(process.platform==='win32'){
      let paths=this.config.codexAppSocket?[this.config.codexAppSocket]:[];
      if(!paths.length){const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',"[IO.Directory]::GetFiles('\\\\.\\pipe\\') | Where-Object { $_ -match 'codex.*app.*tools' } | ConvertTo-Json -Compress"],{timeout:5000}).catch(()=>({stdout:'[]'}));const result=JSON.parse(stdout||'[]');paths=Array.isArray(result)?result:[result];}
      for(const file of paths){if(typeof file!=='string'||!file.startsWith('\\\\.\\pipe\\'))continue;try{const list=await this.transport(file,'tools/list',{threadStartKind:'all'},3000);if(list.tools?.some(t=>t.name==='read_thread'))return {file,tools:list.tools};}catch{}}
      throw new Error('未连接 Windows Codex App Tools。请打开桌面 Codex 并配置本机命名管道；不会启动另一套会话后端。');
    }
    const directory=`/tmp/codex-app-tools-${os.userInfo().uid}`;
    const names=this.config.codexAppSocket?[path.basename(this.config.codexAppSocket)]:await fs.readdir(directory).catch(()=>[]);
    for(const name of names){const file=path.join(directory,name);const stat=await fs.stat(file).catch(()=>null);if(stat?.isSocket()&&stat.uid===os.userInfo().uid){try{const list=await this.transport(file,'tools/list',{threadStartKind:'all'},3000);if(list.tools?.some(t=>t.name==='read_thread'))return {file,tools:list.tools};}catch{}}}
    throw new Error('Codex 桌面应用未连接。请保持电脑上的 Codex 应用打开；不会另起会话后端。');
  }
  async call(tool,args={}){
    if(!allowed.has(tool))throw new Error('不允许此桌面接口操作');
    const context=this.config.codexAppContextThreadId;if(!context)throw new Error('尚未配置桌面远程控制上下文');
    const {file,tools}=await this.socket();const specification=tools.find(t=>t.name===tool);if(!specification)throw new Error('当前桌面版本未提供此功能');
    const result=await this.transport(file,'tools/call',{arguments:args,callerSource:'codex',callId:'tars-remote-'+randomUUID(),hostId:'local',namespace:specification.namespace,threadId:context,tool,turnId:'tars-remote-'+randomUUID()},tool==='create_thread'?90000:25000);
    const text=(result.contentItems||[]).filter(i=>i.type==='inputText').map(i=>i.text).join('\n');
    if(!result.success)throw new Error(text||'桌面 Codex 未接受请求');
    try{return JSON.parse(text);}catch{return {text};}
  }
  async status(){try{if(!/^[\w-]{8,100}$/.test(this.config.codexAppContextThreadId||''))throw new Error('请先配置本机桌面聊天上下文 ID');await this.socket();return {connected:true,mode:'同一桌面会话，不启动第二套执行后端'};}catch(e){return {connected:false,error:e.message};}}
  async read(id,cursor){
    if(!/^[\w-]{8,100}$/.test(id))throw new Error('会话 ID 无效');
    if(cursor&&cursor.length>4096)throw new Error('历史分页标记无效');
    if(isLocalHistoryCursor(cursor))return this.history.read(id,cursor);
    for(const turnLimit of [3,1]){
      try{
        const raw=await this.call('read_thread',{threadId:id,hostId:'local',turnLimit,includeOutputs:false,maxOutputCharsPerItem:600,...cursor?{cursor}:{}});
        if(raw.thread?.id!==id)throw new Error('会话读取目标不一致，请重新选择会话');
        const result=mobileHistory(raw);if(result)return result;
        break;
      }catch(error){
        if(!/exceeds the size limit|oversized turn|桌面对话过大/i.test(error.message))throw error;
      }
    }
    return this.history.read(id,cursor);
  }
  async send(id,prompt,selection={}){
    if(typeof prompt!=='string'||!prompt.trim()||prompt.length>50000)throw new Error('请填写消息，最多 50000 字符');
    const original=await this.read(id);if(original.thread?.kind!=='codex')throw new Error('当前仅支持本机 Codex 桌面会话');
    const selected=selection.model?await this.models.select(original.thread.cwd,selection.model,selection.effort):null;
    return this.call('send_message_to_thread',{threadId:id,hostId:'local',prompt,...selected?{model:selected.model,thinking:selected.effort}:{}});
  }
  async message(id,prompt,requestId,selection={}){
    if(!/^[\w-]{10,100}$/.test(requestId))throw new Error('消息请求 ID 无效');
    const ledger=path.join(this.config.state,'desktop-messages');await fs.mkdir(ledger,{recursive:true,mode:0o700});
    const record=path.join(ledger,requestId+'.json');
    try{const saved=JSON.parse(await fs.readFile(record,'utf8'));if(saved.id!==id||saved.prompt!==prompt)throw new Error('请求 ID 已用于其他消息');if(saved.result)return saved.result;throw new Error('消息已有未确认请求，请查看对话确认接收结果，勿重复发送');}catch(e){if(e.code!=='ENOENT')throw e;}
    await writeDurable(record,JSON.stringify({id,prompt,phase:'sending'}),{exclusive:true});
    const result=await this.send(id,prompt,selection);
    await writeDurable(record,JSON.stringify({id,prompt,result}));return result;
  }
  async receipt(requestId){
    if(!/^[\w-]{10,100}$/.test(requestId))throw new Error('任务请求 ID 无效');
    try{const value=JSON.parse(await fs.readFile(path.join(this.config.state,'desktop-requests',requestId+'.json'),'utf8'));return {found:true,phase:value.phase,result:value.result||null};}catch(error){if(error.code==='ENOENT')return {found:false};throw new Error('任务回执暂时无法读取，请查看本机会话，勿重复提交');}
  }
  async create(directory,prompt,requestId,selection={}){
    if(typeof prompt!=='string'||!prompt.trim()||prompt.length>50000||!/^[\w-]{10,100}$/.test(requestId))throw new Error('新任务参数无效');
    const ledger=path.join(this.config.state,'desktop-requests');await fs.mkdir(ledger,{recursive:true,mode:0o700});const record=path.join(ledger,requestId+'.json');
    try{const saved=JSON.parse(await fs.readFile(record,'utf8'));if((saved.directory&&saved.directory!==directory)||(saved.prompt&&saved.prompt!==prompt))throw new Error('任务请求 ID 已用于其他内容');if(saved.result)return saved.result;throw new Error('任务已有未确认的创建请求，请检查桌面会话列表，勿重复创建');}catch(e){if(e.code!=='ENOENT')throw e;}
    const projects=await this.call('list_projects');
    const project=(projects.projects||[]).filter(p=>p.projectKind==='local'&&p.hostId==='local'&&typeof p.path==='string'&&withinProject(directory,p.path)).sort((a,b)=>b.path.length-a.path.length)[0];
    if(!project)throw new Error('该目录不属于 Codex 的本机项目。请先在桌面 Codex 添加此项目。');
    const selected=await this.models.select(directory,selection.model,selection.effort);
    await writeDurable(record,JSON.stringify({phase:'creating',directory,prompt,time:Date.now()}),{exclusive:true});
    const result=await this.call('create_thread',{title:prompt.trim().split('\n')[0].slice(0,90),prompt:directory===project.path?prompt:`工作目录：${directory}。请在此目录开展以下任务。\n\n${prompt}`,model:selected.model,thinking:selected.effort,target:{type:'project',projectId:project.projectId,environment:{type:'local'}}});
    const accepted={...result,accepted:true,backend:'desktop',model:selected.model,effort:selected.effort};await writeDurable(record,JSON.stringify({phase:'accepted',directory,prompt,result:accepted}));return accepted;
  }
}
