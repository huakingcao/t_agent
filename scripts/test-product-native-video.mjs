import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {loadConfig,ROOT} from '../src/config.mjs';
import {acceptsVideoP95Exception} from './video-performance-exception.mjs';
import {observePerformanceEnvironment} from './performance-environment.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned display required');
const config=await loadConfig(),adb=path.join(process.env.ANDROID_HOME||'/home/tars/Android/Sdk','platform-tools/adb');
if(process.env.TARS_TEST_AUDIO_FIXTURE==='private-pulse'&&process.env.PULSE_SERVER!=='unix:'+path.join(ROOT,'.state/audio-1.2/pulse/pulse.sock'))
 throw new Error('Owned audio acceptance requires its explicit private Pulse server');
const run=promisify(execFile),device='emulator-5556';
let hostPresentationEnvironment=null;
if(process.env.TARS_TEST_EMULATOR_PID){
 const pid=process.env.TARS_TEST_EMULATOR_PID;
 if(!/^[1-9][0-9]*$/.test(pid))throw new Error('Invalid owned emulator PID');
 if(!(await fs.readFile('/proc/'+pid+'/comm','utf8')).startsWith('qemu-system'))throw new Error('Expected the owned QEMU emulator');
 const args=(await fs.readFile('/proc/'+pid+'/cmdline','utf8')).split('\0');
 const env=(await fs.readFile('/proc/'+pid+'/environ','utf8')).split('\0');
 const ownedHiddenAudio=args.includes('-qt-hide-window')&&env.includes('DISPLAY=:99')&&env.includes('PULSE_SINK=phone_output')&&env.includes('PULSE_SERVER=unix:'+path.join(ROOT,'.state/audio-1.2/pulse/pulse.sock'));
 const expectedAvd=process.env.TARS_TEST_AUDIO_AVD||'Pixel_3a_API_36_extension_level_17_x86_64';
 if(!['Pixel_3a_API_36_extension_level_17_x86_64','HkAagentAudioApi35','HkAagentAudioApi30'].includes(expectedAvd)||!args.includes(expectedAvd)||!args.includes('5556')||(!args.includes('-no-window')&&!ownedHiddenAudio))throw new Error('Refusing another desktop or emulator');
 hostPresentationEnvironment={pid:Number(pid)};
 for(const key of ['DISPLAY','__GL_MaxFramesAllowed'])hostPresentationEnvironment[key]=env.find(s=>s.startsWith(key+'='))?.slice(key.length+1)||null;
}
// Only a fixed public graphics-property whitelist; never dump all device state.
const presentationEnvironment={};
for(const property of ['ro.build.version.sdk','debug.sf.vsync_reactor_ignore_present_fences','ro.boot.qemu.vsync','debug.hwui.renderer']){
 presentationEnvironment[property]=(await run(adb,['-s',device,'shell','getprop',property])).stdout.trim()||null;
}
const optimized=process.env.TARS_TEST_OPTIMIZED_NATIVE==='true';
const fault=process.env.TARS_TEST_MEDIA_FAULT;
const faultMethods={fingerprint:'wrongFingerprintFallsBackWithoutNativePixels',renderer:'failedRendererFallsBackWithPixelsAndInput','stalled-renderer':'stalledRendererFallsBackWithPixelsAndInput','terminated-renderer':'terminatedRendererFallsBackWithPixelsAndInput'};
if(fault!==undefined&&!Object.hasOwn(faultMethods,fault))throw new Error('Unknown isolated media fault case');
const runId=randomUUID();
const buildIdentity={};
for(const [packageId,file] of [
 ['com.tars.agentremote',`android/client/build/outputs/apk/${optimized?'benchmark':'debug'}/client-${optimized?'benchmark':'debug'}.apk`],
 ['com.tars.agentremote.test',`android/client/build/outputs/apk/androidTest/${optimized?'benchmark':'debug'}/client-${optimized?'benchmark':'debug'}-androidTest.apk`]
]){
 const apk=path.join(ROOT,file),expected=createHash('sha256').update(await fs.readFile(apk)).digest('hex');
 const location=(await run(adb,['-s',device,'shell','pm','path',packageId])).stdout.trim();
 if(!/^package:\/data\/app\/[A-Za-z0-9_~+./=-]+\/base\.apk$/.test(location))throw new Error('Expected a single owned installed acceptance APK');
 const actual=(await run(adb,['-s',device,'shell','sha256sum',location.slice(8)])).stdout.split(/\s/)[0];
 if(actual!==expected)throw new Error('Installed native acceptance build differs from the artifact being tested');
 buildIdentity[packageId]={file,sha256:actual};
}
buildIdentity.sourceCommit=(await run('git',['rev-parse','HEAD'],{cwd:ROOT})).stdout.trim();
buildIdentity.trackedChanges=(await run('git',['status','--porcelain','--untracked-files=no'],{cwd:ROOT})).stdout.trim().length>0;
if(optimized){
 const uid=await run(adb,['-s',device,'shell','su','0','id','-u']);
 if(uid.stdout.trim()!=='0')throw new Error('Optimized acceptance artifact extraction requires the owned rooted emulator');
}
async function readArtifact(name){
 if(!/^product-native-[a-z-]+\.(json|jsonl|txt)$/.test(name))throw new Error('Invalid owned acceptance artifact');
 return run(adb,['-s',device,'shell',...optimized?['su','0','cat','/data/user/0/com.tars.agentremote/files/'+name]:['run-as','com.tars.agentremote','cat','files/'+name]]);
}

const sudoPassword=process.env.TARS_TEST_SUDO_PASSWORD;delete process.env.TARS_TEST_SUDO_PASSWORD;
const metadata=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json'),'utf8'));
const animation=path.join(metadata.state,'animate');const animationExisted=await fs.access(animation).then(()=>true,()=>false);
const privateNetwork=process.env.TARS_TEST_PRODUCT_PRIVATE==='true';
const sustained=Number(process.env.TARS_TEST_SUSTAINED_MS||0);
const qualityGate=process.env.TARS_TEST_QUALITY_GATE==='true';
const qualityOnly=process.env.TARS_TEST_QUALITY_ONLY==='true';
if(qualityOnly&&!qualityGate)throw new Error('Focused quality gate must be explicit');
if(qualityGate&&(privateNetwork||process.env.TARS_TEST_MEDIA_FAULT))throw new Error('Packet loss gate is scoped to owned local media only');
if(sustained!==0&&(!Number.isInteger(sustained)||sustained<120000||sustained>600000))throw new Error('Sustained native gate requires 120–600 seconds');
if(privateNetwork&&process.env.TARS_AUTHORIZED_TEMPORARY_NODE!=='tars-agent-acceptance-android')throw new Error('Authorized disposable Android node required');
if(metadata.display!==':98')throw new Error('Wrong owned display');
process.kill(metadata.pid,0);
const stopEnvironment=await observePerformanceEnvironment(path.join(config.state,'performance-environment-'+runId+'.jsonl'),runId);
const fixture=spawn(process.execPath,['scripts/start-product-media-fixture.mjs'],{cwd:ROOT,env:process.env,stdio:['ignore','pipe','pipe']});
let output='';fixture.stdout.on('data',data=>output+=data);fixture.stderr.on('data',()=>{});
async function sudoServe(args){return new Promise((resolve,reject)=>{
 const child=spawn('sudo',[sudoPassword?'-S':'-n','tailscale','serve',...args],{stdio:['pipe','pipe','pipe']});let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',()=>{});
 child.stdin.end(sudoPassword?sudoPassword+'\n':undefined);child.on('error',reject);child.on('exit',code=>code===0?resolve(output):reject(new Error('Private test Serve configuration failed')));
})}
let served=false;
const credentials=path.join(config.state,'product-media-credentials.json');
const internalAudioFixture=process.env.TARS_TEST_AUDIO_AVD==='HkAagentAudioApi30';
if(internalAudioFixture&&(!process.env.TARS_TEST_EMULATOR_PID||presentationEnvironment['ro.build.version.sdk']!=='30'))throw new Error('Private fixture staging requires the owned API30 emulator');
const external=internalAudioFixture?'/data/user/0/com.tars.agentremote/files/product-media-credentials.json':'/sdcard/Android/data/com.tars.agentremote/files/product-media-credentials.json';
async function stageCredential(){
 await run(adb,['-s',device,'push',credentials,external]);
 if(internalAudioFixture){
  const uid=(await run(adb,['-s',device,'shell','cmd','package','list','packages','-U','com.tars.agentremote'])).stdout.split('\n')[0].split('uid:')[1]?.trim();
  if(!/^[0-9]+$/.test(uid||''))throw new Error('Owned target UID required');
  for(const args of [['chown',uid+':'+uid,external],['chmod','600',external],['restorecon',external]])await run(adb,['-s',device,'shell',...args]);
 }
}
try {
 await fs.writeFile(animation,'');
 const deadline=Date.now()+10000;
 while(!output.includes('gateway ready')&&Date.now()<deadline&&fixture.exitCode===null)await new Promise(resolve=>setTimeout(resolve,50));
 if(!output.includes('gateway ready'))throw new Error('Owned gateway startup failed');
 await run(adb,['-s',device,'reverse','tcp:3106','tcp:3106']);
 if(privateNetwork){
  const previous=JSON.parse((await run('tailscale',['serve','status','--json'])).stdout);
  const services=Object.entries(previous.Web||{}).filter(([name])=>name.endsWith(':8443'));
  if(services.some(([,service])=>Object.values(service.Handlers||{}).some(handler=>!['http://127.0.0.1:3104','http://127.0.0.1:3106'].includes(handler.Proxy))))throw new Error('Port8443 is not an owned test service');
  await sudoServe(['--bg','--https=8443','http://127.0.0.1:3106']);served=true;
 }
 await fs.writeFile(credentials,JSON.stringify({endpoint:privateNetwork?'https://tars-system-product-name.tail83106a.ts.net:8443/':'http://127.0.0.1:3106/',token:config.token}),{mode:0o600});
 await run(adb,['-s',device,'shell','mkdir','-p',path.posix.dirname(external)]);
 await stageCredential();
 await fs.unlink(credentials);
 const graphics=(await run(adb,['-s',device,'shell','dumpsys','SurfaceFlinger'])).stdout.split('\n').find(line=>line.startsWith('GLES:'));
 if(process.env.TARS_TEST_MEDIA_FAULT!=='fingerprint'&&(!graphics||/llvmpipe|swiftshader/i.test(graphics)))throw new Error('Native animation gate requires a real hardware GLES renderer');
 await fs.writeFile(path.join(config.state,'product-native-attempt-'+runId+'.json'),JSON.stringify({runId,buildIdentity,presentationEnvironment,hostPresentationEnvironment,graphicsRenderer:graphics,fault:fault||null})+'\n');
 await run(adb,['-s',device,'shell',...optimized?['su','0','rm','-f','/data/user/0/com.tars.agentremote/files/product-native-functional-failure.png']:
  ['run-as','com.tars.agentremote','rm','-f','files/product-native-functional-failure.png']]);
 const result=await run(adb,['-s',device,'shell','am','instrument','-w','-r','-e','ownedDesktopFixture',':98',...privateNetwork?['-e','authorizedTemporaryNode','tars-agent-acceptance-android']:[],'-e','class',qualityOnly?'com.tars.agent.mobile.NativeVideoQualityTest':'com.tars.agent.mobile.NativeVideoInteractionTest#'+(faultMethods[fault]||'nativeVideoAndSameLeaseCompatibility'),
 'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:qualityOnly?260000:180000,maxBuffer:4*1024*1024});
 if(qualityOnly){
  await fs.writeFile(path.join(config.state,'product-native-quality.log'),result.stdout+result.stderr);
  const measurements=await readArtifact('product-native-quality.json');await fs.writeFile(path.join(config.state,'product-native-quality.json'),measurements.stdout);
  if(!result.stdout.includes('OK (1 test)'))throw new Error('Actual packet loss/quality recovery failed; inspect native quality log');
  console.log('Focused actual UDP loss and native receive-dimension recovery passed.');
 }
 if(!qualityOnly){
 await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private.log':fault?'product-native-video-'+fault+'.log':'product-native-video.log'),result.stdout+result.stderr);
 if(!result.stdout.includes('OK (1 test)')){
  const snapshot=await run(adb,['-s',device,'shell',...optimized?['su','0','cat','/data/user/0/com.tars.agentremote/files/product-native-functional-failure.png']:
   ['run-as','com.tars.agentremote','cat','files/product-native-functional-failure.png']],{encoding:'buffer',maxBuffer:16*1024*1024}).catch(()=>null);
  if(snapshot)await fs.writeFile(path.join(config.state,'product-native-functional-failure-'+runId+'.png'),snapshot.stdout);
  throw new Error('Native video interaction failed; inspect private acceptance log');
 }
 if(!fault){
  const receipt=await readArtifact('product-native-video-result.json');
  await fs.writeFile(credentials,JSON.stringify({endpoint:privateNetwork?'https://tars-system-product-name.tail83106a.ts.net:8443/':'http://127.0.0.1:3106/',token:config.token}),{mode:0o600});
  await stageCredential();await fs.unlink(credentials);
  const performance=await run(adb,['-s',device,'shell','am','instrument','-w','-r','-e','ownedDesktopFixture',':98',
   ...process.env.TARS_TEST_AUDIO_FIXTURE==='private-pulse'?['-e','ownedAudioFixture','private-pulse']:[],
   ...process.env.TARS_TEST_TRACE_COMPOSITION==='true'?['-e','traceComposition','true']:[],
   ...privateNetwork?['-e','authorizedTemporaryNode','tars-agent-acceptance-android']:[],
   ...sustained?['-e','sustainedDurationMs',String(sustained)]:[],
   '-e','acceptanceRunId',runId,'-e','class','com.tars.agent.mobile.NativeVideoPerformanceTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:180000+sustained,maxBuffer:4*1024*1024});
  await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private-performance.log':'product-native-video-performance.log'),performance.stdout+performance.stderr);
  const environment=await readArtifact('product-native-environment.jsonl');
  const environmentRows=environment.stdout.trim().split('\n').map(JSON.parse);
  if(!environmentRows.length||environmentRows.some(row=>row.runId!==runId))throw new Error('Stale or missing synchronized environment evidence');
  await fs.writeFile(path.join(config.state,'product-native-environment-'+runId+'.jsonl'),environment.stdout);
  const exactFrames=await readArtifact('product-native-frame-metrics.json').catch(()=>null);
  if(exactFrames&&JSON.parse(exactFrames.stdout).runId!==runId)throw new Error('Stale exact frame evidence rejected');
  if(exactFrames)await fs.writeFile(path.join(config.state,privateNetwork?'product-native-frame-metrics-private.json':'product-native-frame-metrics.json'),exactFrames.stdout);

  const metrics=await readArtifact('product-native-video-performance.json').catch(()=>{throw new Error('Production interaction gate failed before metrics; inspect performance log')});
  if(JSON.parse(metrics.stdout).runId!==runId)throw new Error('Stale performance evidence rejected');
  const diagnosticTrace=process.env.TARS_TEST_TRACE_COMPOSITION==='true';
  const verified={runId,buildIdentity,presentationEnvironment,hostPresentationEnvironment,buildMode:optimized?'non-debuggable optimized acceptance':'debug',diagnosticTrace,performancePassed:!diagnosticTrace&&performance.stdout.includes('OK (1 test)'),functional:JSON.parse(receipt.stdout),performance:JSON.parse(metrics.stdout),graphicsRenderer:graphics};
  const timing=await readArtifact('product-native-video-gfx.txt');
  verified.graphicsPipeline=timing.stdout.split('\n').find(line=>line.startsWith('Pipeline='))||null;
  verified.hwuiRendererOverride=(await run(adb,['-s',device,'shell','getprop','debug.hwui.renderer'])).stdout.trim()||null;
  await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private-result.json':'product-native-video-result.json'),JSON.stringify(verified,null,2)+'\n');
  await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private-gfx.txt':'product-native-video-gfx.txt'),timing.stdout);
  const frameStats=await readArtifact('product-native-video-framestats.txt');
  await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private-framestats.txt':'product-native-video-framestats.txt'),frameStats.stdout);
  if(sustained){const endurance=await readArtifact('product-native-sustained.json').catch(()=>null);if(!endurance||JSON.parse(endurance.stdout).runId!==runId){if(!performance.stdout.includes('OK (1 test)'))throw new Error('Interaction failed before endurance completed; inspect this run performance log');throw new Error('Stale endurance evidence rejected');}await fs.writeFile(path.join(config.state,'product-native-sustained.json'),endurance.stdout);}
  if(!performance.stdout.includes('OK (1 test)')){
   const policy=JSON.parse(await fs.readFile(path.join(ROOT,'config/video-performance-exception.json'),'utf8'));
   const sourceSha256=createHash('sha256').update(await fs.readFile(path.join(ROOT,'android/client/src/main/java/com/tars/agent/mobile/NativeVideoSurface.kt'))).digest('hex');
   if(!exactFrames||!acceptsVideoP95Exception({policy,sourceSha256,runId,metrics:JSON.parse(exactFrames.stdout),stdout:performance.stdout}))
    throw new Error('Production frame clock video/animation gate failed; inspect private acceptance log');
   // Preserve performancePassed:false and attach a separate explicit decision.
   verified.userAcceptedP95Exception={referenceRunId:policy.referenceRunId,measuredP95Ms:JSON.parse(exactFrames.stdout).p95Ms,sourceSha256};
   await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private-result.json':'product-native-video-result.json'),JSON.stringify(verified,null,2)+'\n');
   console.log('User-approved P95 exception applied to the same renderer; original strict failure remains recorded.');
  }
  if(qualityGate){
   await fs.writeFile(credentials,JSON.stringify({endpoint:'http://127.0.0.1:3106/',token:config.token}),{mode:0o600});await stageCredential();await fs.unlink(credentials);
   const quality=await run(adb,['-s',device,'shell','am','instrument','-w','-r','-e','ownedDesktopFixture',':98','-e','class','com.tars.agent.mobile.NativeVideoQualityTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:260000,maxBuffer:4*1024*1024});
   await fs.writeFile(path.join(config.state,'product-native-quality.log'),quality.stdout+quality.stderr);
   const measurements=await readArtifact('product-native-quality.json');await fs.writeFile(path.join(config.state,'product-native-quality.json'),measurements.stdout);
   if(!quality.stdout.includes('OK (1 test)'))throw new Error('Actual packet loss/quality recovery failed; inspect native quality log');
  }
 }
 console.log(['renderer','stalled-renderer','terminated-renderer'].includes(fault)?'Failed, stalled or terminated native renderer recovered with actual compatibility pixels and remote touch on the same lease.':fault==='fingerprint'?'Untrusted product video rejected; trusted compatibility remained usable.':'Real product native video, compositor touch and same-lease compatibility switching passed on isolated :98.');
 }
}finally{
 await stopEnvironment();
 let cleanupError;
 if(qualityGate)for(const args of [['-D','INPUT','-j','TARS_NATIVE_QUALITY'],['-F','TARS_NATIVE_QUALITY'],['-X','TARS_NATIVE_QUALITY']])await run(adb,['-s',device,'shell','su','0','iptables','-w','5',...args]).catch(()=>{});
 if(qualityGate)for(const iface of ['eth0','wlan0']){const queue=await run(adb,['-s',device,'shell','su','0','tc','qdisc','show','dev',iface]);if(queue.stdout.includes('qdisc netem 7a1a:'))await run(adb,['-s',device,'shell','su','0','tc','qdisc','del','dev',iface,'root','handle','7a1a:']);}
 if(served)try{await sudoServe(['--https=8443','off'])}catch(error){cleanupError=error}
 if(!animationExisted)await fs.unlink(animation).catch(()=>{});
 await fs.unlink(credentials).catch(()=>{});await run(adb,['-s',device,'shell','rm','-f',external]).catch(()=>{});
 const exited=new Promise(resolve=>fixture.once('exit',resolve));fixture.kill();let timer;
 await Promise.race([exited,new Promise(resolve=>timer=setTimeout(resolve,5000))]);clearTimeout(timer);if(fixture.exitCode===null)fixture.kill('SIGKILL');
 if(cleanupError)throw cleanupError;
}
