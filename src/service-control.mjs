import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,timingSafeEqual} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {ROOT,APP_VERSION} from './config.mjs';
const run=promisify(execFile);
const equal=(a,b)=>typeof a==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export class ServiceManager {
  constructor(state,{probe,restart,clock=Date.now,cooldown=60000,maxHourly=3}={}){this.state=state;this.probe=probe;this.executor=restart;this.clock=clock;this.cooldown=cooldown;this.maxHourly=maxHourly;this.pending=null;this.actions=[];this.failures=0;this.started=clock();}
  async init(){try{this.actions=JSON.parse(await fs.readFile(path.join(this.state,'service-recovery.json'),'utf8'));if(!Array.isArray(this.actions))throw new Error('Invalid recovery ledger');}catch(error){if(error.code!=='ENOENT')throw error;}}
  async save(){const file=path.join(this.state,'service-recovery.json');await fs.writeFile(file+'.tmp',JSON.stringify(this.actions),{mode:0o600});await fs.rename(file+'.tmp',file);}
  async status(){let health;try{health=await this.probe();}catch{health={ok:false};}return {...health,recovering:!!this.pending,failures:this.failures,lastRecovery:this.actions.at(-1)||null,cooldownMs:Math.max(0,this.cooldown-(this.clock()-(this.actions.at(-1)?.time||0)))};}
  restart(requestId,reason='manual'){
    if(typeof requestId!=='string'||!/^[\w-]{16,80}$/.test(requestId)||!['manual','auto','watchdog'].includes(reason))return Promise.reject(new Error('恢复请求无效'));
    const old=this.actions.find(a=>a.requestId===requestId);if(old){if(old.status==='starting'&&this.pending)return this.pending.then(result=>({...result,deduplicated:true}));if(old.status!=='restarted')return Promise.reject(new Error('先前恢复操作失败或结果未确认，请查看服务状态后重新发起'));return Promise.resolve({...old,deduplicated:true});}
    if(this.pending)return this.pending;
    const now=this.clock();if(this.actions.some(a=>now-a.time<this.cooldown)||this.actions.filter(a=>now-a.time<3600000).length>=this.maxHourly)return Promise.reject(new Error('恢复操作频率过高，请稍后重试；每小时最多 3 次'));
    const action={requestId,reason,time:now,status:'starting'};this.actions.push(action);this.actions=this.actions.slice(-100);
    this.pending=(async()=>{await this.save();try{await this.executor();action.status='restarted';this.failures=0;}catch{action.status='failed';throw new Error('工作服务重启失败，请查看服务托管日志');}finally{await this.save();}return {...action};})().finally(()=>this.pending=null);return this.pending;
  }
  async tick(){if(this.pending||this.clock()-this.started<60000)return;try{if((await this.probe()).ok){this.failures=0;return;}}catch{}this.failures++;if(this.failures>=3)try{await this.restart('watchdog-'+this.clock(),'watchdog');}catch{} }
}
export function createController({token,state,manager,workstation=null}){
  const server=http.createServer(async(req,res)=>{
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
    try{
      const url=new URL(req.url,'http://'+req.headers.host);if(req.headers.origin){const origin=new URL(req.headers.origin);if(origin.host!==req.headers.host||!['https:','http:'].includes(origin.protocol))return send(403,{error:'跨站恢复请求被拒绝'});}
      const pathname=url.pathname.replace(/^\/control(?=\/)/,'');if(pathname==='/api/health'&&req.method==='GET')return send(200,{ok:true,version:APP_VERSION});
      const bearer=req.headers.authorization?.replace(/^Bearer /,'');const cookie=req.headers.cookie?.match(/(?:^|;\s*)happy_core=([a-f0-9]{64})(?:;|$)/)?.[1];let valid=equal(bearer,token);
      if(!valid&&cookie){try{const hash=createHash('sha256').update(cookie).digest('hex');const sessions=JSON.parse(await fs.readFile(path.join(state,'browser-sessions.json'),'utf8'));valid=sessions.some(([key,expiry])=>key===hash&&expiry>Date.now());}catch{}}
      if(!valid)return send(401,{error:'恢复服务需要有效配对认证'});
      if(pathname==='/api/status'&&req.method==='GET')return send(200,await manager.status());
      if(pathname==='/api/restart'&&req.method==='POST'){let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>4096)return send(413,{error:'恢复请求过大'});chunks.push(chunk);}const data=JSON.parse(Buffer.concat(chunks).toString());return send(200,await manager.restart(data.requestId,data.reason));}
      if(workstation&&req.method==='POST'&&['/api/workstation/start','/api/workstation/stop','/api/workstation/configure'].includes(pathname)){
        let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>16384)return send(413,{error:'服务操作输入过大'});chunks.push(chunk)}
        const data=JSON.parse(Buffer.concat(chunks).toString()||'{}');
        if(pathname.endsWith('/start'))return send(200,await workstation.start());
        if(pathname.endsWith('/stop'))return send(200,await workstation.stop());
        return send(200,await workstation.configure(data));
      }
      return send(404,{error:'恢复接口不存在'});
    }catch(error){send(400,{error:error.message});}
  });return server;
}
export async function startController(){
  const state=path.join(ROOT,'.state'),token=(await fs.readFile(path.join(state,'access-token'),'utf8')).trim();if(!/^[a-f0-9]{64}$/.test(token))throw new Error('Invalid workstation identity');
  // Recovery must survive malformed main configuration and does not import its runtime.
  const port=Number(process.env.TARS_CONTROLLER_PORT||3090),mainPort=Number(process.env.TARS_WORKBENCH_PORT||3088);if(![port,mainPort].every(p=>Number.isInteger(p)&&p>0&&p<65536))throw new Error('Invalid controller port');
  const probe=async()=>{try{const response=await fetch(`http://127.0.0.1:${mainPort}/api/health`,{signal:AbortSignal.timeout(3000)});const data=await response.json();return {ok:response.ok&&data.ok===true,version:data.version};}catch{return {ok:false};}};
  const restart=async()=>{if(process.platform==='win32')await run('powershell.exe',['-NoProfile','-NonInteractive','-File',path.join(ROOT,'scripts/restart-work-service.ps1')],{timeout:25000});else await run('sudo',['-n','/bin/systemctl','restart','happy-local-core.service'],{timeout:25000});};
  const manager=new ServiceManager(state,{probe,restart});await manager.init();const server=createController({token,state,manager});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});let checking=false;const interval=setInterval(async()=>{if(checking)return;checking=true;try{await manager.tick();}finally{checking=false;}},5000);interval.unref();console.log('Independent recovery controller on loopback:'+port);
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{clearInterval(interval);server.closeAllConnections();server.close(()=>process.exit());});return {server,manager};
}
if(process.argv[1]===fileURLToPath(import.meta.url))await startController();
