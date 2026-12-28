import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import net from 'node:net';
import {NetworkCore} from './network.mjs';
import {migrateUnattendedServe} from './private-serve.mjs';
import {installedRuntime} from './runtime.mjs';
const [role,runtimeDirectory,state,ownerState]=process.argv.slice(2);
if(!['provision','gateway'].includes(role)||!path.isAbsolute(state||'')||!['win32','linux'].includes(process.platform)||process.platform==='linux'&&process.getuid()!==0)throw new Error('System desktop role requires a privileged installation');
const expected=process.platform==='win32'?path.join(process.env.ProgramData||'C:\\ProgramData','TarsAgent','desktop'): '/var/lib/tars-agent-desktop';
if(path.normalize(state)!==path.normalize(expected))throw new Error('Unexpected system desktop state path');
const runtime=await installedRuntime(runtimeDirectory);
const {writeDurable}=await import(pathToFileURL(path.join(runtime.root,'src/durable-state.mjs')));
await fs.mkdir(state,{recursive:true,mode:0o700});
if(process.platform==='linux'){const stat=await fs.lstat(state);if(stat.uid!==0||stat.isSymbolicLink()||(stat.mode&0o077))throw new Error('System desktop state must be root-private')}
const identity=path.join(state,'access-token');
if(role==='provision'){
 if(!path.isAbsolute(ownerState||''))throw new Error('Explicit workstation identity required');
 const source=path.join(ownerState,'access-token');const stat=await fs.lstat(source);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>128)throw new Error('Invalid workstation identity file');
 const token=(await fs.readFile(source,'utf8')).trim();if(!/^[a-f0-9]{64}$/.test(token))throw new Error('Invalid workstation pairing identity');
 try{const existing=(await fs.readFile(identity,'utf8')).trim();if(existing!==token)throw new Error('System desktop belongs to a different pairing identity')}catch(e){if(e.code!=='ENOENT')throw e;await writeDurable(identity,token,{exclusive:true})}
 const sessions=path.join(ownerState,'browser-sessions.json');
 if(!await fs.access(path.join(state,'browser-sessions.json')).then(()=>true,()=>false))try{
  const input=await fs.readFile(sessions,'utf8');if(input.length>2*1024*1024)throw new Error('Pairing records too large');const rows=JSON.parse(input);if(!Array.isArray(rows)||rows.length>10000||rows.some(row=>!Array.isArray(row)||!/^[a-f0-9]{64}$/.test(row[0])||!Number.isFinite(row[1])))throw new Error('Invalid existing pairing records');await writeDurable(path.join(state,'browser-sessions.json'),input,{exclusive:true});
 }catch(e){if(e.code!=='ENOENT')throw e}
 if(process.platform==='win32'){
  const capture=path.join(process.env.ProgramData,'TarsAgent','capture');await fs.mkdir(capture,{recursive:true});
  await promisify(execFile)('icacls.exe',[capture,'/inheritance:r','/grant:r','*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'],{windowsHide:true,timeout:10000});
  const secret=path.join(state,'capture-password');let password;
  try{password=(await fs.readFile(secret,'utf8')).trim()}catch(e){if(e.code!=='ENOENT')throw e;password=randomBytes(6).toString('base64');await writeDurable(secret,password,{exclusive:true})}
  if(password.length!==8)throw new Error('Invalid system capture password');
  const ini=path.join(capture,'ultravnc.ini');
  await writeDurable(ini,'[admin]\r\nUseRegistry=0\r\nLoopbackOnly=1\r\nAllowLoopback=1\r\nHTTPConnect=0\r\nAuthRequired=1\r\nSocketConnect=1\r\nAutoPortSelect=0\r\nPortNumber=5905\r\nQuerySetting=2\r\nQueryTimeout=0\r\nDisableTrayIcon=1\r\nAllowProperties=0\r\nAllowEditClients=0\r\nAllowShutdown=0\r\n');
  await new Promise((resolve,reject)=>{import('node:child_process').then(({spawn})=>{const child=spawn(path.join(runtime.windowsCaptureDirectory,'setpasswd.exe'),['--stdin'],{windowsHide:true,env:{...process.env,TARS_CAPTURE_INI:ini},stdio:['pipe','ignore','ignore']});const timer=setTimeout(()=>{child.kill();reject(new Error('System capture setup timed out'))},10000);child.once('error',e=>{clearTimeout(timer);reject(e)});child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(new Error('System capture authentication setup failed'))});child.stdin.on('error',()=>{});child.stdin.end(password+'\n')}).catch(reject)});
 }
 console.log('System desktop identity prepared; original user state preserved.');
}else{
 const token=(await fs.readFile(identity,'utf8')).trim();
 const {NativeRemote}=await import(pathToFileURL(path.join(runtime.root,'src/native-remote.mjs')));
 const {sendRfbText}=await import(pathToFileURL(path.join(runtime.root,'src/rfb-text.mjs')));
 const {createUnattendedGateway}=await import(pathToFileURL(path.join(runtime.root,'src/unattended-gateway.mjs')));
 const config={state,vncPort:5905,...process.platform==='win32'?{systemCapture:true,vncPassword:(await fs.readFile(path.join(state,'capture-password'),'utf8')).trim()}:{unattendedCapture:true}};
 let remote;const desktop={call:async(action,{text})=>{if(!['type','paste'].includes(action))throw new Error('System desktop only accepts leased input');const target=remote.lease;await sendRfbText({port:5905,password:remote.password,text,current:()=>remote.lease===target})}};
 remote=new NativeRemote(config,{read(){throw new Error('User tasks unavailable in system service')}},desktop);
 const {ServiceManager}=await import(pathToFileURL(path.join(runtime.root,'src/service-control.mjs')));
 const captureReady=()=>new Promise(resolve=>{const socket=net.connect(5905,'127.0.0.1');let done=false;const finish=ok=>{if(done)return;done=true;socket.destroy();resolve(ok)};socket.setTimeout(1500,()=>finish(false));socket.once('connect',()=>finish(true));socket.once('error',()=>finish(false))});
 const recovery=new ServiceManager(state,{probe:async()=>({ok:process.platform==='linux'&&!remote.child||await captureReady(),systemDesktop:true}),restart:async()=>{
  remote.invalidate();const previous=remote.child;remote.child=null;previous?.kill();remote.ready=null;
  if(process.platform==='win32')await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Restart-Service -Name TarsAgentCapture -ErrorAction Stop"],{windowsHide:true,timeout:30000});
 }});await recovery.init();
 let recovering=false;const watchdog=setInterval(async()=>{if(recovering)return;recovering=true;try{await recovery.tick()}catch{console.error('System desktop recovery check failed')}finally{recovering=false}},5000);watchdog.unref();
 const app=await createUnattendedGateway({token,state,remote,recovery});await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(3191,'127.0.0.1',resolve)});
 const network=new NetworkCore({binary:runtime.network,stateDirectory:state,systemService:true,...process.platform==='linux'?{socketPath:'/run/tars-agent-network/core.sock'}:{}});
 let migrating=false;const migrate=async()=>{if(migrating)return;migrating=true;try{await migrateUnattendedServe(network)}catch{console.error('Existing private route migration pending')}finally{migrating=false}};
 const routeWatchdog=setInterval(migrate,30000);routeWatchdog.unref();void migrate();
 let stopping=false;const stop=async()=>{if(stopping)return;stopping=true;clearInterval(watchdog);clearInterval(routeWatchdog);await app.close();process.exit(0)};process.once('SIGTERM',stop);process.once('SIGINT',stop);
 console.log('System desktop gateway listening on product loopback port.');
}
