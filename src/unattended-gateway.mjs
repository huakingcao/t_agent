import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {writeDurable} from './durable-state.mjs';

const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const hash=value=>createHash('sha256').update(value).digest('hex');
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
async function body(req){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>256*1024)throw new Error('输入过大');chunks.push(chunk)}return JSON.parse(Buffer.concat(chunks).toString()||'{}');}
// This is a routing boundary, not an elevated agent. Only the ordinary user backend
// implements files, tasks and tools; no such operation executes in this process.
export function userRoute(method,p){
 if(method==='GET')return /^\/api\/(?:status|models|sessions|history(?:\/[\w-]+)?|codex\/threads|codex\/thread\/[\w-]+|tasks\/receipt|files|preview|approvals|desktop\/(?:display|frame|windows))$/.test(p);
 if(method==='POST')return /^\/api\/(?:tasks(?:\/release)?|directories|codex\/(?:message|open)|approvals|tools|desktop\/(?:display(?:\/confirm)?|input))$/.test(p);
 return false;
}

/** Stable boot endpoint; authenticated leases retain their original execution owner. */
export async function createUnattendedGateway({token,state,remote,userPort=3188,probeUser,recovery,version='1.0.0'}){
 if(!/^[a-f0-9]{64}$/.test(token)||!path.isAbsolute(state)||userPort!==3188)throw new Error('Invalid system gateway identity');
 const sessionFile=path.join(state,'browser-sessions.json');let rows=[];
 try{rows=JSON.parse(await fs.readFile(sessionFile,'utf8'));if(!Array.isArray(rows)||rows.length>10000)throw new Error('Invalid pairing state')}catch(e){if(e.code!=='ENOENT')throw e}
 const sessions=new Map(rows.filter(row=>Array.isArray(row)&&/^[a-f0-9]{64}$/.test(row[0])&&Number.isFinite(row[1])&&row[1]>Date.now()));
 let saving=Promise.resolve();const persist=()=>{for(const [key,expires]of sessions)if(expires<=Date.now())sessions.delete(key);const data=JSON.stringify([...sessions]);saving=saving.catch(()=>{}).then(()=>writeDurable(sessionFile,data));return saving};
 const cookie=req=>req.headers.cookie?.match(/(?:^|;\s*)happy_core=([a-f0-9]{64})(?:;|$)/)?.[1];
 const authorized=req=>equal(req.headers.authorization?.replace(/^Bearer /,''),token)||!!(cookie(req)&&sessions.get(hash(cookie(req)))>Date.now());
 const sameOrigin=req=>{if(!req.headers.origin)return true;try{const origin=new URL(req.headers.origin);return ['http:','https:'].includes(origin.protocol)&&origin.host===req.headers.host}catch{return false}};
 const leases=new Map(),controllers=new Map(),attempts=new Map();
 const userHeaders=req=>({...req.headers,authorization:'Bearer '+token,host:'127.0.0.1:'+userPort,...req.headers.origin?{origin:'http://127.0.0.1:'+userPort}:{}});
 async function callUser(route,values,timeout=30000){const response=await fetch('http://127.0.0.1:'+userPort+route,{method:values===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:values===undefined?undefined:JSON.stringify(values),signal:AbortSignal.timeout(timeout)});const text=await response.text();if(text.length>2*1024*1024)throw new Error('工作服务响应过大');const data=JSON.parse(text);if(!response.ok)throw new Error(data.error||'用户工作服务不可用');return data;}
 const userReady=probeUser||(async()=>{try{await callUser('/api/tasks/receipt?requestId=system-desktop-readiness',undefined,1500);return true}catch{return false}});
 function lease(key){const value=leases.get(key);if(!value||value.expires<Date.now())throw new Error('桌面连接已过期，请重新连接');return value;}
 async function cancel(value){for(const socket of value.sockets||[])socket.destroy();if(value.owner==='user')await callUser('/api/remote/close',{lease:value.key});else remote.cancel({lease:value.key});leases.delete(value.key);}
 function proxy(req,res){const upstream=http.request({hostname:'127.0.0.1',port:userPort,path:req.url,method:req.method,headers:userHeaders(req)},result=>{res.writeHead(result.statusCode,result.headers);result.pipe(res)});upstream.setTimeout(30000,()=>upstream.destroy(new Error('用户服务超时')));upstream.on('error',()=>{if(!res.headersSent)json(res,503,{error:'工作用户未登录或工作服务未就绪；通用远程桌面仍可连接'});else res.destroy()});req.on('aborted',()=>upstream.destroy());res.on('close',()=>upstream.destroy());req.pipe(upstream);}
 const server=http.createServer(async(req,res)=>{
  try{
   if(!sameOrigin(req))return json(res,403,{error:'跨站请求被拒绝'});
   const url=new URL(req.url,'http://127.0.0.1');const p=url.pathname;
   if(p==='/api/health'&&req.method==='GET')return json(res,200,{ok:true,version,systemDesktop:true});
   if(p==='/api/login'&&req.method==='POST'){
    const input=await body(req);if(!equal(input.token,token)){const ip=req.socket.remoteAddress;let entry=attempts.get(ip);if(!entry||Date.now()-entry.time>60000)entry={time:Date.now(),count:0};entry.count++;attempts.set(ip,entry);return json(res,entry.count>10?429:401,{error:'配对密钥无效'})}
    const key=randomBytes(32).toString('hex');sessions.set(hash(key),Date.now()+15552000000);await persist();res.setHeader('Set-Cookie',`happy_core=${key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=15552000${req.headers['x-forwarded-proto']==='https'?'; Secure':''}`);return json(res,200,{ok:true});
   }
   if(!authorized(req))return json(res,401,{error:'请先配对这台电脑'});
   if(p==='/control/api/status'&&req.method==='GET')return json(res,200,recovery?await recovery.status():{ok:true,systemDesktop:true});
   if(p==='/control/api/restart'&&req.method==='POST'){
    if(!recovery)return json(res,503,{error:'系统恢复服务不可用'});
    const input=await body(req);return json(res,200,await recovery.restart(input.requestId,input.reason));
   }
   if(p==='/api/logout'&&req.method==='POST'){if(cookie(req))sessions.delete(hash(cookie(req)));await persist();res.setHeader('Set-Cookie','happy_core=; Max-Age=0; Path=/');return json(res,200,{ok:true})}
   if(p==='/api/remote/open'&&req.method==='POST'){
    const input=await body(req);if(!/^[\w-]{16,80}$/.test(input.controllerId)||!Number.isSafeInteger(input.seq)||input.seq<1||typeof input.id!=='string'||input.id.length>80)throw new Error('远程控制参数无效');
    if(controllers.size>=1000&&!controllers.has(input.controllerId))throw new Error('远程控制器过多');
    if(input.seq<=(controllers.get(input.controllerId)||0))throw new Error('会话选择已过期');controllers.set(input.controllerId,input.seq);
    const useUser=await userReady();if(!useUser&&input.id!=='desktop')return json(res,503,{error:'工作用户尚未登录；可以先连接通用桌面完成系统登录'});
    const result=useUser?await callUser('/api/remote/open',input):await remote.open(input);
    const record={owner:useUser?'user':'system',key:result.lease,controllerId:input.controllerId,seq:input.seq,expires:Date.now()+43200000,sockets:new Set()};
    if(controllers.get(input.controllerId)!==input.seq){await cancel(record);throw new Error('会话选择已过期')}
    for(const old of leases.values())await cancel(old).catch(()=>{});
    leases.set(record.key,record);return json(res,200,{...result,executionOwner:record.owner});
   }
   if(p==='/api/remote/close'&&req.method==='POST'){
    const input=await body(req);const value=leases.get(input.lease);
    if(value)await cancel(value);
    if(input.controllerId&&Number.isSafeInteger(input.seq))controllers.set(input.controllerId,Math.max(controllers.get(input.controllerId)||0,input.seq+.5));
    return json(res,200,{ok:true});
   }
   if(p.startsWith('/api/remote/')&&(req.method==='GET'||req.method==='POST')){
    const input=req.method==='POST'?await body(req):null;const record=lease(input?.lease||url.searchParams.get('lease'));
    if(record.owner==='user')return json(res,200,await callUser(req.url,input||undefined));
    if(p==='/api/remote/media'&&req.method==='GET')return json(res,200,{enabled:false,input:'system RFB lease'});
    if(p==='/api/remote/text'&&req.method==='POST')return json(res,200,await remote.text(input));
    return json(res,409,{error:'系统登录界面使用兼容画面；登录后重新连接可使用用户视频'});
   }
   if(p==='/api/status'&&req.method==='GET'&&!await userReady())return json(res,200,{host:'系统桌面',version,roots:[],desktop:{configured:true,available:true},codexApp:{connected:false,error:'工作用户未登录'},systemDesktop:true});
   if(userRoute(req.method,p)){if(!await userReady())return json(res,503,{error:'工作用户未登录，开发机任务与显示设置需在登录后使用'});return proxy(req,res)}
   return json(res,403,{error:'系统桌面入口不允许此操作'});
  }catch(error){if(!res.headersSent)json(res,400,{error:error.message});else res.destroy()}
 });
 server.on('upgrade',(req,socket,head)=>{
  try{
   const url=new URL(req.url,'http://127.0.0.1');if(!sameOrigin(req)||!authorized(req)||url.pathname!=='/api/remote/socket')throw new Error('连接未授权');
   const record=lease(url.searchParams.get('lease'));
   if(record.owner==='system')return remote.upgrade(req,socket,head,record.key,()=>authorized(req)&&leases.has(record.key));
   record.sockets.add(socket);const timer=setInterval(()=>{if(!authorized(req)||!leases.has(record.key))socket.destroy()},1000);timer.unref();socket.on('close',()=>{clearInterval(timer);record.sockets.delete(socket)});
   const upstream=http.request({hostname:'127.0.0.1',port:userPort,path:req.url,method:'GET',headers:userHeaders(req)});
   upstream.on('upgrade',(res,peer,extra)=>{socket.write(`HTTP/1.1 ${res.statusCode} Switching Protocols\r\n`+Object.entries(res.headers).map(([k,v])=>`${k}: ${v}`).join('\r\n')+'\r\n\r\n');if(extra.length)socket.write(extra);if(head.length)peer.write(head);socket.pipe(peer).pipe(socket);peer.on('error',()=>socket.destroy());socket.on('error',()=>peer.destroy());socket.on('close',()=>peer.destroy());peer.on('close',()=>socket.destroy())});
   upstream.on('error',()=>socket.destroy());upstream.on('response',()=>socket.destroy());upstream.setTimeout(10000,()=>upstream.destroy());upstream.end();
  }catch{socket.destroy()}
 });
 return {server,close:async()=>{for(const value of leases.values())await cancel(value).catch(()=>{});server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await saving;remote.close();}};
}
