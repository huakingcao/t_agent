import {writeDurable} from './durable-state.mjs';
import {DisplaySettings} from './display-settings.mjs';
import http from 'node:http';
import {adaptBrowserProbe,adaptDisplayBuffer} from './novnc-assets.mjs';
import {NativeRemote} from './native-remote.mjs';
import {MediaHost} from './media-host.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig, ROOT, APP_VERSION } from './config.mjs';
import { Files } from './files.mjs';
import { History } from './history.mjs';
import { BrowserTools } from './browser.mjs';
import { DesktopTools } from './desktop.mjs';
import {WindowsDesktopTools} from './windows-desktop.mjs';
import { HappyBridge } from './happy.mjs';
import { CoreTools, mcpContent } from './tools.mjs';
import {Models} from './models.mjs';
import {CodexApp} from './codex-app.mjs';
import {TaskRequests} from './task-requests.mjs';

const PAIRING_SECONDS=30*24*3600;
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;const left=Buffer.from(a),right=Buffer.from(b);return left.length===right.length&&timingSafeEqual(left,right);};
async function body(req) {
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>1024*1024)throw new Error('请求过大');chunks.push(chunk);}
  return chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{};
}
const send=(res,code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};

export async function createApp(config) {
  const files=new Files(config),history=new History(config),browser=new BrowserTools(config),desktop=process.platform==='win32'?new WindowsDesktopTools(config):new DesktopTools(config),models=new Models(config),happy=new HappyBridge(config,files,models);
  const displaySettings=new DisplaySettings(desktop,{stateFile:path.join(config.state,'display-pending.json')});
  const codexApp=new CodexApp(config,models);
  const taskRequests=new TaskRequests(config,files,codexApp,happy);
  const remote=new NativeRemote(config,codexApp,desktop);
  const media=new MediaHost({...config,root:ROOT});remote.onInvalidate=lease=>media.revoke(lease);
  const sessionFile=path.join(config.state,'browser-sessions.json');
  const sessionHash=key=>createHash('sha256').update(key).digest('hex');
  let savedSessions=[];
  try { savedSessions=JSON.parse(await fs.readFile(sessionFile,'utf8')); }
  catch(e) { if(e.code!=='ENOENT')throw e; }
  const sessions=new Map(savedSessions.filter(([key,expiry])=>/^[a-f0-9]{64}$/.test(key)&&Number.isFinite(expiry)&&expiry>Date.now()));
  let savingSessions=Promise.resolve();
  const saveSessions=()=>{
    for(const [key,expiry] of sessions)if(expiry<=Date.now())sessions.delete(key);
    const snapshot=JSON.stringify([...sessions]);
    savingSessions=savingSessions.catch(()=>{}).then(async()=>{
      await writeDurable(sessionFile,snapshot);
    });
    return savingSessions;
  };
  const authorized=req=>{const bearer=req.headers.authorization?.replace(/^Bearer /,'');const cookie=req.headers.cookie?.match(/(?:^|;\s*)happy_core=([a-f0-9]{64})(?:;|$)/)?.[1];return same(bearer,config.token)||!!(cookie&&sessions.get(sessionHash(cookie))>Date.now());};
  const loginAttempts=new Map();
  const capabilities=async()=>{const [happyState,codexState,desktopState]=await Promise.all([happy.status(),codexApp.status(),desktop.status()]);return ({
    host:'本开发机',roots:config.roots,version:APP_VERSION,
    happy:happyState,
    codexApp:codexState,
    history:'只读原始 Codex 会话数据库和记录',
    browser:{mode:config.browserCdpUrl?'已配置本机浏览器桥接':'独立浏览器配置；现有登录状态未继承'},
    desktop:desktopState,
    skills:{inherited:true,note:'读取本机 Codex 配置与技能；MCP 授权和浏览器登录需逐项验证'},
    integrations:[
      {name:'Git / SSH / 仓库映射',state:'复用本机环境，待新会话验证'},
      {name:'飞书会话读取',state:'技能已保留，浏览器登录桥接待验证'},
      {name:'飞书个人文档',state:'技能已保留，个人认证与所有者核验待验证'},
      {name:'Jenkins 大包 / 小包',state:'本机流程知识保留，浏览器认证待验证'},
    ],
  });};
  const tools=new CoreTools(config,files,browser,desktop,capabilities);
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      const url=new URL(req.url,'http://'+req.headers.host);
      if(req.headers.origin) {
        const origin=new URL(req.headers.origin);
        if(origin.host!==req.headers.host||!['http:','https:'].includes(origin.protocol))return send(res,403,{error:'跨站请求被拒绝'});
      }
      if(url.pathname==='/api/health'&&req.method==='GET')return send(res,200,{ok:true,version:APP_VERSION});
      if(url.pathname==='/downloads/Tars-Agent.apk'&&req.method==='GET') {
        if(await fs.access(path.join(config.state,'delivery-hold')).then(()=>true,()=>false))return send(res,503,{error:'当前安装包仍在补充验收，暂不提供下载'});
        const apk=await fs.readFile(path.join(ROOT,'dist',`HkAagent-${APP_VERSION}.apk`));
        res.setHeader('Content-Type','application/vnd.android.package-archive');
        res.setHeader('Content-Disposition',`attachment; filename="HkAagent-${APP_VERSION}.apk"`);
        res.setHeader('Content-Length',apk.length);return res.end(apk);
      }
      if(url.pathname==='/api/login'&&req.method==='POST') {
        const ip=req.socket.remoteAddress,data=await body(req);
        if(!same(data.token,config.token)){
          const old=loginAttempts.get(ip)||{time:Date.now(),count:0};
          if(Date.now()-old.time>60000){old.time=Date.now();old.count=0;}
          old.count++;loginAttempts.set(ip,old);
          return send(res,old.count>10?429:401,{error:old.count>10?'登录请求过多，请稍后重试':'配对密钥无效'});
        }
        // Valid reconnects must not exhaust the failed-pairing budget, including
        // several clients sharing one Tailscale Serve address.
        loginAttempts.delete(ip);
        const key=randomBytes(32).toString('hex');sessions.set(sessionHash(key),Date.now()+PAIRING_SECONDS*1000);await saveSessions();
        res.setHeader('Set-Cookie',`happy_core=${key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${PAIRING_SECONDS}${req.socket.encrypted||req.headers['x-forwarded-proto']==='https'?'; Secure':''}`);
        return send(res,200,{ok:true});
      }
      if(url.pathname.startsWith('/api/')) {
        const bearer=req.headers.authorization?.replace(/^Bearer /,'');
        const cookie=req.headers.cookie?.match(/(?:^|;\s*)happy_core=([a-f0-9]{64})(?:;|$)/)?.[1];
        const trusted=same(bearer,config.token);
        if(!trusted&&(!cookie||!(sessions.get(sessionHash(cookie))>Date.now())))return send(res,401,{error:'请先配对本开发机'});
        if(url.pathname==='/api/logout'&&req.method==='POST'){if(cookie)sessions.delete(sessionHash(cookie));await saveSessions();res.setHeader('Set-Cookie','happy_core=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(res,200,{ok:true});}
        if(url.pathname==='/api/remote/open'&&req.method==='POST')return send(res,200,await remote.open(await body(req)));
        if(url.pathname==='/api/remote/text'&&req.method==='POST')return send(res,200,await remote.text(await body(req)));
        if(url.pathname==='/api/remote/close'&&req.method==='POST')return send(res,200,remote.cancel(await body(req)));
        if(url.pathname==='/api/remote/media'&&req.method==='GET'){remote.check(url.searchParams.get('lease'));return send(res,200,{enabled:!!config.mediaPython,audio:!!config.mediaPython&&config.mediaAudioEnabled!==false,codecs:['H264','VP8'],maximumWidth:1920,input:'current RFB lease'});}
        if(url.pathname==='/api/remote/media/offer'&&req.method==='POST'){
          const value=await body(req);const lease=remote.check(value.lease);
          const offer=config.mediaAudioEnabled===false?{...value,audio:false,audioEnabled:false}:value;
          return send(res,200,await media.offer(lease.key,offer,()=>{try{return remote.check(lease.key)===lease}catch{return false}}));
        }
        if(url.pathname==='/api/remote/media/audio'&&req.method==='POST'){const value=await body(req);remote.check(value.lease);const result=await media.audio(value.peerId,value.lease,value.enabled,value.sequence);remote.check(value.lease);return send(res,200,result);}
        if(url.pathname==='/api/remote/media/quality'&&req.method==='POST'){const value=await body(req);remote.check(value.lease);const result=await media.quality(value.peerId,value.lease,value.quality,value.sequence,value.paused);remote.check(value.lease);return send(res,200,result);}
        if(url.pathname==='/api/remote/media/close'&&req.method==='POST'){const value=await body(req);remote.check(value.lease);return send(res,200,await media.closePeer(value.peerId,value.lease));}
        if(url.pathname==='/api/remote/media/stats'&&req.method==='GET'){const lease=url.searchParams.get('lease');remote.check(lease);const result=await media.statistics(lease);remote.check(lease);return send(res,200,result);}
        if(url.pathname==='/api/status'&&req.method==='GET')return send(res,200,await capabilities());
        if(url.pathname==='/api/tasks/receipt'&&req.method==='GET')return send(res,200,await taskRequests.receipt(url.searchParams.get('requestId')));
        if(url.pathname==='/api/models'&&req.method==='GET'){const directory=url.searchParams.get('directory')||config.roots[0];await files.resolve(directory,true);return send(res,200,await models.catalog(directory));}
        if(url.pathname==='/api/sessions'&&req.method==='GET')return send(res,200,await happy.catalog());
        if(url.pathname==='/api/codex/threads'&&req.method==='GET')return send(res,200,await codexApp.call('list_threads',{limit:50}));
        if(url.pathname.startsWith('/api/codex/thread/')&&req.method==='GET')return send(res,200,await codexApp.read(decodeURIComponent(url.pathname.slice(18)),url.searchParams.get('cursor')||undefined));
        if(url.pathname==='/api/codex/message'&&req.method==='POST'){const d=await body(req);return send(res,200,await codexApp.message(d.id,d.text,d.requestId,d.model?{model:d.model,effort:d.effort}:undefined));}
        if(url.pathname==='/api/codex/open'&&req.method==='POST'){const d=await body(req);await codexApp.read(d.id);return send(res,200,await codexApp.call('navigate_to_codex_page',{threadId:d.id}));}
        if(url.pathname==='/api/history'&&req.method==='GET')return send(res,200,await history.read());
        if(url.pathname.startsWith('/api/history/')&&req.method==='GET')return send(res,200,await history.read(decodeURIComponent(url.pathname.slice(13))));
        if(url.pathname==='/api/files'&&req.method==='GET')return send(res,200,await files.list(url.searchParams.get('path')||config.roots[0]));
        if(url.pathname==='/api/preview'&&req.method==='GET') {
          const p=await files.preview(url.searchParams.get('path'));
          res.setHeader('Content-Type',p.mime);res.setHeader('Content-Disposition',`inline; filename*=UTF-8''${encodeURIComponent(p.name)}`);res.end(p.data);return;
        }
        if(url.pathname==='/api/approvals'&&req.method==='GET')return send(res,200,tools.approvals());
        if(url.pathname==='/api/desktop/display'&&req.method==='GET')return send(res,200,await displaySettings.list());
        if(url.pathname==='/api/desktop/display'&&req.method==='POST')return send(res,200,await displaySettings.change(await body(req)));
        if(url.pathname==='/api/desktop/display/confirm'&&req.method==='POST')return send(res,200,await displaySettings.confirm((await body(req)).id));
        if(url.pathname==='/api/desktop/frame'&&req.method==='GET')return send(res,200,await desktop.frame());
        if(url.pathname==='/api/desktop/windows'&&req.method==='GET')return send(res,200,await desktop.call('windows'));
        if(url.pathname==='/api/desktop/input'&&req.method==='POST'){const d=await body(req);return send(res,200,await desktop.input(d.frameId,d.action,d.arguments||{}));}
        if(url.pathname==='/api/approvals'&&req.method==='POST'){const d=await body(req);if(typeof d.allow!=='boolean')throw new Error('审批结果无效');tools.decide(d.id,d.allow);return send(res,200,{ok:true});}
        if(url.pathname==='/api/mcp/call'&&req.method==='POST'){if(!trusted)return send(res,403,{error:'工具接口仅供本机 Agent 使用'});const d=await body(req);return send(res,200,mcpContent(await tools.call(d.name,d.arguments)));}
        if(url.pathname==='/api/tools'&&req.method==='POST') {
          const d=await body(req);if(!['browser_tabs','browser_screenshot','browser_read','desktop_screenshot'].includes(d.name))throw new Error('手机界面仅提供只读直接操作');
          return send(res,200,mcpContent(await tools.call(d.name,d.arguments,true)));
        }
        if(url.pathname==='/api/tasks'&&req.method==='GET')return send(res,200,await happy.sessions());
        if(url.pathname==='/api/tasks/release'&&req.method==='POST'){const d=await body(req);return send(res,200,await taskRequests.release(d.requestId));}
        if(url.pathname==='/api/directories'&&req.method==='POST'){const d=await body(req);return send(res,200,await files.createDirectory(d.path));}
        if(url.pathname==='/api/tasks'&&req.method==='POST'){return send(res,200,await taskRequests.create(await body(req)));}
        if(url.pathname==='/api/messages'&&req.method==='POST'){const d=await body(req);return send(res,200,await happy.send(d.id,d.text,d.requestId,d.model?{model:d.model,effort:d.effort}:undefined));}
        if(url.pathname==='/api/resume'&&req.method==='POST') {
          const d=await body(req);if(d.confirmStopped!==true)throw new Error('需确认该会话在原桌面已停止，避免两套后端同时执行');
          const original=await history.read(d.id);if(!original)throw new Error('原会话不存在');
          return send(res,200,await happy.resume(d.id,original.cwd));
        }
        return send(res,404,{error:'接口不存在'});
      }
      if(url.pathname.startsWith('/novnc/')){const relative=decodeURIComponent(url.pathname.slice(7));if(!/^(?:core|vendor)\/[a-zA-Z0-9_/.-]+\.js$/.test(relative)||relative.split('/').includes('..'))return send(res,404,{error:'文件不存在'});res.setHeader('Content-Type','text/javascript');const source=await fs.readFile(path.join(ROOT,'node_modules','@novnc','novnc',relative),'utf8');return res.end(relative==='core/util/browser.js'?adaptBrowserProbe(source):relative==='core/display.js'?adaptDisplayBuffer(source):source);}
      const staticFiles={'/':'index.html','/boot.js':'boot.js','/app.js':'app.js','/workflow-state.js':'workflow-state.js','/remote-viewport.js':'remote-viewport.js','/styles.css':'styles.css','/motion.js':'motion.js','/manifest.webmanifest':'manifest.webmanifest','/sw.js':'sw.js','/icon.svg':'icon.svg'};
      const target=staticFiles[url.pathname];if(!target)return send(res,404,{error:'页面不存在'});
      const mime=target.endsWith('.css')?'text/css':target.endsWith('.js')?'text/javascript':target.endsWith('.svg')?'image/svg+xml':target.endsWith('.webmanifest')?'application/manifest+json':'text/html';
      res.setHeader('Content-Type',mime+'; charset=utf-8');res.end(await fs.readFile(path.join(ROOT,'public',target)));
    } catch(e) { if(!res.headersSent)send(res,e.taskNotStarted?422:400,{error:e.message,taskNotStarted:e.taskNotStarted===true});else res.end(); }
  });
  server.on('upgrade',(req,socket,head)=>{try{const url=new URL(req.url,'http://'+req.headers.host);const origin=new URL(req.headers.origin);if(origin.host!==req.headers.host||!['https:','http:'].includes(origin.protocol)||url.pathname!=='/api/remote/socket')throw new Error('跨站连接');remote.upgrade(req,socket,head,url.searchParams.get('lease'),()=>authorized(req));}catch{socket.destroy();}});
  server.requestTimeout=340000;
  return {server,tools,browser,remote,media,async close(){await displaySettings.serial(()=>displaySettings.restore()).catch(()=>{});remote.close();await media.close();tools.close();await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const config=await loadConfig();const app=await createApp(config);
  // Prepare hardware-free audio at workstation startup, independently of phones.
  app.media.prepareOutput().catch(() => {});
  await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(config.port,config.host,resolve);});
  const localUrl=`http://127.0.0.1:${config.port}`;
  await fs.writeFile(path.join(config.state,'server.json'),JSON.stringify({pid:process.pid,localUrl,time:Date.now()}),{mode:0o600});
  console.log('Happy 本机工作台：'+localUrl+'（配对密钥仅保存在私有文件中）');
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,async()=>{await app.close();process.exit(0);});
}
