import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeDurable} from './durable-state.mjs';

const run=promisify(execFile);
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{16,80}$/.test(value);
const digest=value=>createHash('sha256').update(value).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));

/** Fixed native commands only. No client-supplied program, arguments or shell. */
export function nativePowerCommands(platform=process.platform,systemRoot=process.env.SystemRoot){
 if(platform==='linux')return {boot:['/bin/cat',['/proc/sys/kernel/random/boot_id']],restart:requestId=>['/usr/bin/systemd-run',['--quiet','--collect','--unit=hkaagent-reboot-'+requestId,'--on-active=10s','/usr/bin/systemctl','--no-block','--ignore-inhibitors','reboot']]};
 if(platform==='win32'){
  if(typeof systemRoot!=='string'||!/^([A-Za-z]:)[\\/]Windows$/i.test(systemRoot))throw new Error('Invalid Windows system directory');
  const system=path.win32.join(systemRoot,'System32');
  return {boot:[path.win32.join(system,'WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',"(Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToUniversalTime().ToString('o')"]],restart:()=>[path.win32.join(system,'shutdown.exe'),['/r','/t','10','/d','p:4:1','/c','HkAagent: user confirmed remote restart']]};
 }
 throw new Error('Unsupported power management platform');
}
export async function nativeBootId(commands=nativePowerCommands()){
 const {stdout}=await run(...commands.boot,{timeout:15000,windowsHide:true,maxBuffer:8192});
 const value=stdout.trim();if(!value||value.length>128)throw new Error('Cannot verify machine boot identity');
 return digest(value);
}

/** Durable at-most-once submission; a reboot is confirmed by a different OS boot ID. */
export class MachinePower {
 constructor(state,{bootId,execute,clock=Date.now,save=writeDurable,platform=process.platform}={}){
  if(!path.isAbsolute(state)||!/^[a-f0-9]{64}$/.test(bootId)||typeof execute!=='function')throw new Error('Invalid power controller configuration');
  this.file=path.join(state,'machine-power.json');this.bootId=bootId;this.execute=execute;this.clock=clock;this.save=save;this.platform=platform;this.rows=[];this.pending=null;this.broken=false;
 }
 async init(){
  try{
   const data=await fs.readFile(this.file,'utf8');if(data.length>256*1024)throw new Error('Oversized power ledger');
   const rows=JSON.parse(data);
   if(!Array.isArray(rows)||rows.length>256||rows.some(r=>!id(r.requestId)||!/^[a-f0-9]{64}$/.test(r.bootId)||!Number.isSafeInteger(r.time)||!['submitting','scheduled','uncertain','failed'].includes(r.status))||new Set(rows.map(r=>r.requestId)).size!==rows.length)throw new Error('Invalid power ledger');
   this.rows=rows;
  }catch(error){if(error.code!=='ENOENT')throw error}
 }
 receipt(row){return row?{...row,rebootObserved:row.bootId!==this.bootId,currentBootId:this.bootId}:null}
 status(){return {supported:true,platform:this.platform,bootId:this.bootId,delaySeconds:10,storageHealthy:!this.broken,lastRequest:this.receipt(this.rows.at(-1))}}
 lookup(requestId){if(!id(requestId))throw new Error('重启请求编号无效');return this.receipt(this.rows.find(r=>r.requestId===requestId))}
 restart(input){
  if(!input||!id(input.requestId)||input.confirmation!=='RESTART_COMPUTER'||!/^[a-f0-9]{64}$/.test(input.bootId))return Promise.reject(new Error('整机重启需要明确确认和当前开机身份'));
  const old=this.rows.find(row=>row.requestId===input.requestId);
  if(old)return Promise.resolve({...this.receipt(old),deduplicated:true});
  if(input.bootId!==this.bootId)return Promise.reject(new Error('电脑已重新启动，请重新查询状态后确认'));
  if(this.broken)return Promise.reject(new Error('重启记录未能持久保存，已阻止新操作；请检查电脑存储'));
  if(this.pending)return Promise.reject(new Error('已有重启请求正在提交，请查询其结果'));
  const now=this.clock();
  if(this.rows.some(row=>now-row.time<60000)||this.rows.filter(row=>now-row.time<3600000).length>=3)return Promise.reject(new Error('重启过于频繁，请稍后再试；每小时最多三次'));
  this.pending=this.submit(input,now).finally(()=>{this.pending=null});return this.pending;
 }
 async submit(input,now){
  const row={requestId:input.requestId,bootId:this.bootId,time:now,status:'submitting'};
  this.rows.push(row);this.rows=this.rows.slice(-256);
  try{await this.save(this.file,JSON.stringify(this.rows));}catch{this.rows.pop();this.broken=true;throw new Error('无法持久保存重启请求，未执行重启')}
  try{await this.execute(input.requestId);row.status='scheduled'}catch{row.status='uncertain'}
  try{await this.save(this.file,JSON.stringify(this.rows));}catch{this.broken=true;throw new Error('重启请求结果未能保存，可能已经生效；请查询状态，勿重复操作')}
  return this.receipt(row);
 }
}

/** Separate loopback server: no dependency on capture, desktop gateway or Codex. */
export function createPowerServer({token,state,power}){
 if(!/^[a-f0-9]{64}$/.test(token)||!path.isAbsolute(state))throw new Error('Invalid power server identity');
 const server=http.createServer(async(req,res)=>{
  const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value))};
  try{
   if(req.headers.origin){const origin=new URL(req.headers.origin);if(!['http:','https:'].includes(origin.protocol)||origin.host!==req.headers.host)return send(403,{error:'跨站电源操作被拒绝'})}
   const url=new URL(req.url,'http://localhost'),route=url.pathname.replace(/^\/power(?=\/)/,'');
   let authorized=equal(req.headers.authorization?.replace(/^Bearer /,''),token);
   const cookie=req.headers.cookie?.match(/(?:^|;\s*)happy_core=([a-f0-9]{64})(?:;|$)/)?.[1];
   if(!authorized&&cookie){
    const data=await fs.readFile(path.join(state,'browser-sessions.json'),'utf8').catch(error=>{if(error.code==='ENOENT')return '[]';throw new Error('无法读取配对身份，请检查系统服务存储')});if(data.length>2*1024*1024)throw new Error('Invalid pairing state');
    const rows=JSON.parse(data);authorized=Array.isArray(rows)&&rows.some(row=>Array.isArray(row)&&row[0]===digest(cookie)&&Number.isFinite(row[1])&&row[1]>Date.now());
   }
   if(!authorized)return send(401,{error:'请先配对此电脑；电源操作需要有效认证'});
   if(route==='/api/status'&&req.method==='GET')return send(200,power.status());
   if(route==='/api/receipt'&&req.method==='GET')return send(200,{request:power.lookup(url.searchParams.get('requestId'))});
   if(route==='/api/restart'&&req.method==='POST'){
    if(!req.headers['content-type']?.startsWith('application/json'))return send(415,{error:'电源操作需要 JSON 请求'});
    const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>4096)return send(413,{error:'重启请求过大'});chunks.push(chunk)}
    return send(202,await power.restart(JSON.parse(Buffer.concat(chunks).toString())));
   }
   return send(404,{error:'电源接口不存在'});
  }catch(error){send(400,{error:error.message})}
 });
 server.requestTimeout=5000;server.headersTimeout=5000;return server;
}
