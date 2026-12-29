import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {MachinePower,createPowerServer} from '../src/machine-power.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned Android emulator required');
const device=process.env.TARS_TEST_ANDROID_DEVICE||'emulator-5558';
if(!/^emulator-\d+$/.test(device))throw new Error('Owned emulator required');
const adb=path.join(process.env.ANDROID_HOME||'/home/tars/Android/Sdk','platform-tools/adb'),run=promisify(execFile);
const command=args=>run(adb,['-s',device,...args],{timeout:180000,maxBuffer:4*1024*1024});
if(!(await command(['emu','avd','name'])).stdout.startsWith('TarsAgent'))throw new Error('Owned TarsAgent emulator required');
const directory=await fs.mkdtemp(path.resolve('.state/power-android-'));
const token=randomBytes(32).toString('hex'),cookie=randomBytes(32).toString('hex'),hash=createHash('sha256').update(cookie).digest('hex');
await fs.writeFile(path.join(directory,'browser-sessions.json'),JSON.stringify([[hash,Date.now()+600000]]));
let power,restarts=0,clock=Date.now(),dropNext=false;
const boot=async()=>{
 power=new MachinePower(directory,{bootId:createHash('sha256').update('fixture-boot-'+restarts).digest('hex'),clock:()=>clock,execute:async()=>{restarts++;clock+=61000;setTimeout(()=>boot().catch(console.error),500)}});await power.init();
};await boot();
const powerServer=createPowerServer({token,state:directory,power:{status:()=>power.status(),lookup:id=>power.lookup(id),restart:input=>power.restart(input)}});
const proxy=http.createServer(async(req,res)=>{
 try{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  if(req.url==='/api/login'){
   if(JSON.parse(Buffer.concat(chunks)).token!==token){res.writeHead(401);return res.end('{}')}
   res.setHeader('Set-Cookie','happy_core='+cookie+'; HttpOnly; SameSite=Strict');return res.end('{}');
  }
  if(req.url==='/__test/count')return res.end(JSON.stringify({restarts}));
  if(req.url==='/__test/drop-next'){dropNext=true;return res.end('{}')}
  const response=await fetch('http://127.0.0.1:3141'+req.url,{method:req.method,headers:{Cookie:req.headers.cookie||'','Content-Type':'application/json'},...req.method==='POST'?{body:Buffer.concat(chunks)}:{}});
  const data=await response.text();if(dropNext&&req.url==='/power/api/restart'){dropNext=false;return res.destroy()}
  res.writeHead(response.status,{'Content-Type':'application/json'});res.end(data);
 }catch{res.writeHead(500);res.end('{}')}
});
const original={size:(await command(['shell','wm','size'])).stdout,density:(await command(['shell','wm','density'])).stdout,font:(await command(['shell','settings','get','system','font_scale'])).stdout.trim()};
const external='/sdcard/Android/data/com.tars.agentremote/files/power-test-credentials.json';
try{
 await new Promise(resolve=>powerServer.listen(3141,'127.0.0.1',resolve));await new Promise(resolve=>proxy.listen(3140,'127.0.0.1',resolve));
 await command(['reverse','tcp:3140','tcp:3140']);
 const credentials=path.join(directory,'credentials.json');await fs.writeFile(credentials,JSON.stringify({token}),{mode:0o600});await command(['push',credentials,external]);await fs.unlink(credentials);
 const invoke=async(method,extras=[])=>{
  const output=await command(['shell','am','instrument','-w','-r','-e','ownedPowerFixture','true',...extras,'-e','class','com.tars.agent.mobile.MachinePowerTest#'+method,'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
  await fs.mkdir('.state/power-1.1.2',{recursive:true});await fs.writeFile('.state/power-1.1.2/android-power-'+(extras.at(-1)||'functional')+'.log',output.stdout+output.stderr);
  if(!output.stdout.includes('OK (1 test)'))throw new Error('Android power gate failed; inspect private log');
 };
 await invoke('confirmationLostResponseAndRecoveryNeverReplayRestart');
 for(const profile of [{name:'narrow',size:'960x1920',density:480,font:1},{name:'large',size:'960x1920',density:480,font:2},{name:'xiaomi',size:'1080x2340',density:440,font:1.3},{name:'landscape',size:'2340x1080',density:480,font:1.3}]){
  await command(['shell','wm','size',profile.size]);await command(['shell','wm','density',String(profile.density)]);await command(['shell','settings','put','system','font_scale',String(profile.font)]);
  await invoke('powerConfirmationFitsNarrowLargeFontAndLandscape',['-e','powerLayoutName',profile.name]);
 }
 if(restarts!==2)throw new Error('Unexpected simulated reboot count');
 for(const name of ['narrow','large','xiaomi','landscape']){const result=await run(adb,['-s',device,'exec-out','run-as','com.tars.agentremote','cat','files/power-layout-'+name+'.png'],{encoding:'buffer',maxBuffer:8*1024*1024});await fs.writeFile('.state/power-1.1.2/android-power-layout-'+name+'.png',result.stdout)}
 console.log('Passed physical touch confirmation/cancel, durable lost-response recovery, per-computer and concurrent request isolation, and four measured power UI layouts. These fixture checks do not establish actual OS reboot.');
}finally{
 await command(['shell','wm','size',original.size.match(/Override size: (\S+)/)?.[1]||'reset']).catch(()=>{});
 await command(['shell','wm','density',original.density.match(/Override density: (\d+)/)?.[1]||'reset']).catch(()=>{});
 await command(original.font==='null'?['shell','settings','delete','system','font_scale']:['shell','settings','put','system','font_scale',original.font]).catch(()=>{});
 await command(['shell','rm','-f',external]).catch(()=>{});await command(['reverse','--remove','tcp:3140']).catch(()=>{});
 proxy.closeAllConnections();powerServer.closeAllConnections();await Promise.all([new Promise(resolve=>proxy.close(resolve)),new Promise(resolve=>powerServer.close(resolve))]);await fs.rm(directory,{recursive:true,force:true});
}
