// Test-only HTTP fault injection proxy. Desktop traffic targets the owned :98 fixture.
import http from 'node:http';import net from 'node:net';import fs from 'node:fs';import {loadConfig,ROOT} from '../src/config.mjs';
import {BrowserTools} from '../src/browser.mjs';
const config=await loadConfig();const metadata=JSON.parse(fs.readFileSync(config.state+'/isolated-desktop-target.json'));
if(metadata.display!==':98')throw new Error('Native tests require an isolated desktop');
let approvalPending=true;let mode='normal',creates=0,lastPrompt='';const receipts=new Map(),sockets=new Set();
const realBrowser=new BrowserTools({...config,state:metadata.state+'/native-browser',desktopDisplay:null,browserCdpUrl:null});
const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:3101');
 if(url.pathname==='/__test/identity')return json(res,200,{isolatedPid:metadata.pid,state:metadata.state,display:metadata.display});
 if(url.pathname==='/__test/mode'){mode=url.searchParams.get('value')||'normal';approvalPending=true;creates=0;receipts.clear();return json(res,200,{ok:true});}
 if(url.pathname==='/__test/events'){let events=[];try{events=fs.readFileSync(metadata.state+'/animate.events','utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));}catch(error){if(error.code!=='ENOENT')return json(res,500,{error:'Fixture event capture failed'});}return json(res,200,{events});}
 if(url.pathname==='/__test/stats')return json(res,200,{creates,receipts:receipts.size,lastPrompt});
 if(mode==='offline'&&url.pathname!=='/__test/mode'){req.socket.destroy();return;}
 if(mode==='expired'&&url.pathname.startsWith('/api/'))return json(res,401,{error:'Injected expired pairing'});
 if(mode==='malformed'&&url.pathname==='/api/status'){res.end('invalid JSON');return;}
 if(url.pathname==='/api/preview'&&url.searchParams.get('path')==='native-slow-preview'){
  res.writeHead(200,{'Content-Type':'application/pdf','Content-Length':2097152});
  const timer=setInterval(()=>res.write(Buffer.alloc(1024)),200);
  res.on('close',()=>clearInterval(timer));return;
 }
 if(url.pathname==='/api/approvals'){
  if(req.method==='POST'){approvalPending=false;return json(res,200,{ok:true});}
  return json(res,200,approvalPending?[{id:'native-approval',name:'native-test-operation',args:{readOnly:true}}]:[]);
 }
 if(url.pathname==='/api/tools'&&req.method==='POST'){
  const chunks=[];for await(const data of req)chunks.push(data);const body=JSON.parse(Buffer.concat(chunks));
  if(mode==='real-browser'){
   try{
    if(body.name==='browser_tabs'){const context=await realBrowser.getContext(),page=context.pages()[0];await page.setContent('<title>Native real browser</title><h1>Real workstation browser preview</h1><p>中文工程预览</p>');return json(res,200,{content:[{type:'text',text:JSON.stringify(await realBrowser.call('tabs',{}))}]});}
    if(body.name==='browser_screenshot'){const shot=await realBrowser.call('screenshot',body.arguments);await realBrowser.close();return json(res,200,{content:[{type:'image',data:shot.image.toString('base64'),mimeType:shot.mime}]});}
   }catch(error){return json(res,500,{error:'Owned browser preview failed'});}
  }
  if(body.name==='browser_tabs')return json(res,200,{content:[{type:'text',text:JSON.stringify([{id:7,title:'Native isolated browser',url:'about:blank'}])}]});
  if(body.name==='browser_screenshot')return json(res,200,{content:[{type:'image',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',mimeType:'image/png'}]});
 }
 if(url.pathname==='/api/models')return json(res,200,{defaultModel:'native-test',defaultEffort:'high',models:[{id:'native-test',efforts:['low','high'],defaultEffort:'high'},{id:'native-second',efforts:['low'],defaultEffort:'low'}]});
 if(url.pathname==='/api/tasks'&&req.method==='POST'){
  const chunks=[];for await(const data of req)chunks.push(data);const body=JSON.parse(Buffer.concat(chunks));creates++;lastPrompt=body.prompt;
  if(mode==='reject-task')return json(res,422,{error:'工作目录不存在',taskNotStarted:true});
  const accepted={threadId:'native-fixture-thread',accepted:true,model:body.model,effort:body.effort};receipts.set(body.requestId,accepted);
  if(mode==='lost-response'){req.socket.destroy();return;}if(mode==='pending-receipt'){receipts.set(body.requestId,null);req.socket.destroy();return;}
  return json(res,200,accepted);
 }
 if(url.pathname==='/api/tasks/release'){const chunks=[];for await(const data of req)chunks.push(data);const body=JSON.parse(Buffer.concat(chunks));if(receipts.has(body.requestId))return json(res,409,{error:'原请求可能已创建任务'});return json(res,200,{released:true});}
 if(url.pathname==='/api/directories')return json(res,200,{created:true});
 if(url.pathname==='/api/tasks/receipt'){const id=url.searchParams.get('requestId');return json(res,200,{found:receipts.has(id),phase:receipts.has(id)?'creating':null,result:receipts.get(id)||null});}
 if(url.pathname==='/api/codex/threads')return json(res,200,{threads:[{id:'native-fixture-thread',title:'Native fixture chat',kind:'codex',hostId:'local',status:'active',cwd:ROOT}],pinnedThreads:[]});
 if(url.pathname==='/api/codex/thread/native-fixture-thread'){
  if(mode==='history-error')return json(res,400,{error:'Tool response exceeds the size limit. A single oversized turn cannot be returned by this tool.'});
  if(mode==='history-mismatch')return json(res,200,{thread:{id:'wrong-fixture-thread'},turns:[],page:{}});
  return json(res,200,{thread:{id:'native-fixture-thread',title:'Native fixture chat',kind:'codex',cwd:ROOT},turns:[{status:'completed',items:[{type:'agentMessage',text:url.searchParams.has('cursor')?'NATIVE_OLDER_RECORD_OK':'NATIVE_RECORD_OK'}]}],page:url.searchParams.has('cursor')?{}:{nextCursor:'native-older'}});
 }
 const upstream=http.request({host:'127.0.0.1',port:3098,path:req.url,method:req.method,headers:req.headers},response=>{res.writeHead(response.statusCode,response.headers);response.pipe(res);});req.pipe(upstream);upstream.on('error',()=>{if(!res.headersSent)json(res,503,{error:'Isolated fixture unavailable'});else res.destroy();});
});
server.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));});
server.on('upgrade',(req,socket,head)=>{socket.setNoDelay(true);const upstream=net.connect(3098,'127.0.0.1',()=>{const headers=Object.entries(req.headers).map(([k,v])=>k+': '+v).join('\r\n');upstream.write(req.method+' '+req.url+' HTTP/'+req.httpVersion+'\r\n'+headers+'\r\n\r\n');if(head.length)upstream.write(head);socket.pipe(upstream);upstream.pipe(socket);});upstream.setNoDelay(true);socket.on('error',()=>upstream.destroy());upstream.on('error',()=>socket.destroy());socket.on('close',()=>upstream.destroy());});
server.listen(3101,'127.0.0.1',()=>console.log('Native fixture ready: loopback3101; desktop :98; fault injection and no external writes.'));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{for(const socket of sockets)socket.destroy();realBrowser.close().finally(()=>server.close(()=>process.exit()));});
