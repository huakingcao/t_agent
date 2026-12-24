import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import dgram from 'node:dgram';
import {spawn} from 'node:child_process';

const root=process.cwd(), output=path.join(root,'.state','architecture-media');
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Explicit isolated desktop test mode is required');
const fixture=JSON.parse(await fs.readFile(path.join(root,'.state','isolated-desktop-target.json'),'utf8'));
if(fixture.display!==':98'||!path.resolve(fixture.state).startsWith(path.join(root,'.state')+path.sep))throw new Error('Owned :98 fixture is required');
process.kill(fixture.pid,0);
const local=Object.values(os.networkInterfaces()).flat().filter(v=>v&&v.family==='IPv4'&&!v.internal&&!v.address.startsWith('100.')&&!v.address.startsWith('169.254.'));
const host=process.env.TARS_POC_HOST_IP||local[0]?.address;
if(!local.some(v=>v.address===host))throw new Error('Media host must be a local physical IPv4 address');
const adb=path.join(process.env.ANDROID_HOME||'/home/tars/Android/Sdk','platform-tools','adb');
const device=process.env.TARS_TEST_ANDROID_DEVICE||'emulator-5556';
if(!device.startsWith('emulator-'))throw new Error('Media PoC only operates on an owned emulator');
const python=path.join(root,'.state','media-python','bin','python');
await fs.mkdir(output,{recursive:true});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const tcpPort=await new Promise((resolve,reject)=>{const server=net.createServer();server.on('error',reject);server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port));});});
const udpPort=await new Promise((resolve,reject)=>{const socket=dgram.createSocket('udp4');socket.on('error',reject);socket.bind(0,host,()=>{const port=socket.address().port;socket.close(()=>resolve(port));});});
async function run(command,args,options={}) {
  return await new Promise((resolve,reject)=>{
    const child=spawn(command,args,{cwd:options.cwd||root,env:{...process.env,ANDROID_HOME:'/home/tars/Android/Sdk',...options.env},stdio:['ignore','pipe','pipe']});
    let text='';const append=chunk=>{if(text.length<8*1024*1024)text+=chunk;};child.stdout.on('data',append);child.stderr.on('data',append);
    const timer=setTimeout(()=>{child.kill('SIGTERM');setTimeout(()=>child.kill('SIGKILL'),1000).unref();},options.timeout||180000);
    child.on('error',error=>{clearTimeout(timer);reject(error);});
    child.on('close',async code=>{clearTimeout(timer);if(options.log)await fs.writeFile(path.join(output,options.log),text);if(code!==0)reject(new Error(`${path.basename(command)} failed (${code}); inspect ${options.log||'command output'}`));else resolve(text);});
  });
}
const invoke=args=>run(adb,['-s',device,...args]);
const marker=path.join(fixture.state,'animate');
let hadMarker=false, server=null, reversed=false, serverLog='';
try {
  hadMarker=await fs.stat(marker).then(()=>true,()=>false);
  await fs.writeFile(marker,'media feasibility continuous updates\n');
  await run(python,['-m','unittest','discover','-s','media','-p','test_*.py'],{log:'dtls-record-tests.txt'});
  await run('./gradlew',[':client:assembleDebug',':client:assembleDebugAndroidTest'],{cwd:path.join(root,'android'),log:'build.txt'});
  server=spawn(python,['media/architecture_poc.py'],{cwd:root,env:{...process.env,DISPLAY:':98',TARS_TEST_ISOLATED_DESKTOP:'true',TARS_POC_ANDROID_EMULATOR:'true',TARS_POC_HOST_IP:host,TARS_POC_SIGNAL_PORT:String(tcpPort),TARS_POC_UDP_PORT:String(udpPort)},stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{if(serverLog.length<4*1024*1024)serverLog+=chunk;});
  const endpoint=`http://127.0.0.1:${tcpPort}`;
  let ready=false;
  for(let count=0;count<50;count++){if(server.exitCode!==null)throw new Error('Owned media service exited');try{const response=await fetch(`${endpoint}/health`,{signal:AbortSignal.timeout(500)});if(response.ok){ready=true;break;}}catch{}await sleep(100);}
  if(!ready)throw new Error('Owned media service did not become ready');
  for(const bad of [null,{}, {type:'offer',sdp:'broken'}, {type:'offer',sdp:'x',candidates:Array(33).fill({candidate:'x'})}]) {
    const response=await fetch(`${endpoint}/offer`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(bad),signal:AbortSignal.timeout(5000)});
    if(response.status!==400)throw new Error(`Malformed negotiation was not rejected: ${response.status}`);
    if((await (await fetch(`${endpoint}/health`)).json()).peers!==0)throw new Error('Malformed negotiation leaked a peer');
  }
  await invoke(['install','-r',path.join(root,'android/client/build/outputs/apk/debug/client-debug.apk')]);
  await invoke(['install','-r',path.join(root,'android/client/build/outputs/apk/androidTest/debug/client-debug-androidTest.apk')]);
  await invoke(['reverse',`tcp:${tcpPort}`,`tcp:${tcpPort}`]);reversed=true;
  const result=await run(adb,['-s',device,'shell','am','instrument','-w','-e','class','com.tars.agent.mobile.MediaPocTest','-e','mediaHost',host,'-e','mediaEndpoint',endpoint,'-e','mediaUdpPort',String(udpPort),'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{log:'instrumentation.txt'});
  if(!result.includes('OK (3 tests)'))throw new Error('Native media, fingerprint or compositor test failed');
  const health=await(await fetch(`${endpoint}/health`)).json();
  if(health.peers!==0||health.maximumDatagram<1||health.maximumDatagram>1200)throw new Error('Media cleanup or packet budget failed');
  await invoke(['pull','/sdcard/Android/data/com.tars.agentremote/files/media-poc-surface.png',path.join(output,'compositor.png')]);
  const logs=await invoke(['logcat','-d','-s','System.out']);
  await fs.writeFile(path.join(output,'media-markers.txt'),logs.split('\n').filter(line=>line.includes('MEDIA_')).join('\n'));
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify({stage:'isolated-architecture-poc',tests:3,dtlsRecordTests:4,malformedNegotiations:4,codec:'H264',health,network:'emulator outbound UDP; no tailnet/VPN/DERP claim',productAcceptance:false},null,2)+'\n');
  console.log('Native media PoC passed: H264, control echo, fingerprint rejection, changing compositor pixels, bounded packets and cleanup. Full product acceptance remains pending.');
} finally {
  if(reversed)await invoke(['reverse','--remove',`tcp:${tcpPort}`]).catch(()=>{});
  if(server){server.kill('SIGTERM');await Promise.race([new Promise(resolve=>server.once('close',resolve)),sleep(3000)]);if(server.exitCode===null)server.kill('SIGKILL');}
  await fs.writeFile(path.join(output,'server.txt'),serverLog);
  if(!hadMarker)await fs.rm(marker,{force:true});
}
