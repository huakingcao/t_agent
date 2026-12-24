import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {loadConfig,ROOT} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned display required');
const config=await loadConfig(),adb=path.join(process.env.ANDROID_HOME||'/home/tars/Android/Sdk','platform-tools/adb');
const run=promisify(execFile),device='emulator-5556';
const sudoPassword=process.env.TARS_TEST_SUDO_PASSWORD;delete process.env.TARS_TEST_SUDO_PASSWORD;
const metadata=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json'),'utf8'));
const animation=path.join(metadata.state,'animate');const animationExisted=await fs.access(animation).then(()=>true,()=>false);
const privateNetwork=process.env.TARS_TEST_PRODUCT_PRIVATE==='true';
const sustained=Number(process.env.TARS_TEST_SUSTAINED_MS||0);
if(sustained!==0&&(!Number.isInteger(sustained)||sustained<120000||sustained>600000))throw new Error('Sustained native gate requires 120–600 seconds');
if(privateNetwork&&process.env.TARS_AUTHORIZED_TEMPORARY_NODE!=='tars-agent-acceptance-android')throw new Error('Authorized disposable Android node required');
if(metadata.display!==':98')throw new Error('Wrong owned display');
process.kill(metadata.pid,0);
const fixture=spawn(process.execPath,['scripts/start-product-media-fixture.mjs'],{cwd:ROOT,env:process.env,stdio:['ignore','pipe','pipe']});
let output='';fixture.stdout.on('data',data=>output+=data);fixture.stderr.on('data',()=>{});
async function sudoServe(args){return new Promise((resolve,reject)=>{
 const child=spawn('sudo',[sudoPassword?'-S':'-n','tailscale','serve',...args],{stdio:['pipe','pipe','pipe']});let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',()=>{});
 child.stdin.end(sudoPassword?sudoPassword+'\n':undefined);child.on('error',reject);child.on('exit',code=>code===0?resolve(output):reject(new Error('Private test Serve configuration failed')));
})}
let served=false;
const credentials=path.join(config.state,'product-media-credentials.json');
const external='/sdcard/Android/data/com.tars.agentremote/files/product-media-credentials.json';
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
 await run(adb,['-s',device,'push',credentials,external]);
 await fs.unlink(credentials);
 const graphics=(await run(adb,['-s',device,'shell','dumpsys','SurfaceFlinger'])).stdout.split('\n').find(line=>line.startsWith('GLES:'));
 if(process.env.TARS_TEST_MEDIA_FAULT!=='fingerprint'&&(!graphics||/llvmpipe|swiftshader/i.test(graphics)))throw new Error('Native animation gate requires a real hardware GLES renderer');
 const result=await run(adb,['-s',device,'shell','am','instrument','-w','-r','-e','ownedDesktopFixture',':98',...privateNetwork?['-e','authorizedTemporaryNode','tars-agent-acceptance-android']:[],'-e','class','com.tars.agent.mobile.NativeVideoInteractionTest#'+(process.env.TARS_TEST_MEDIA_FAULT==='fingerprint'?'wrongFingerprintFallsBackWithoutNativePixels':'nativeVideoAndSameLeaseCompatibility'),
 'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:180000,maxBuffer:4*1024*1024});
 await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private.log':process.env.TARS_TEST_MEDIA_FAULT==='fingerprint'?'product-native-video-fingerprint.log':'product-native-video.log'),result.stdout+result.stderr);
 if(!result.stdout.includes('OK (1 test)'))throw new Error('Native video interaction failed; inspect private acceptance log');
 if(process.env.TARS_TEST_MEDIA_FAULT!=='fingerprint'){
  const receipt=await run(adb,['-s',device,'shell','run-as','com.tars.agentremote','cat','files/product-native-video-result.json']);
  await fs.writeFile(credentials,JSON.stringify({endpoint:privateNetwork?'https://tars-system-product-name.tail83106a.ts.net:8443/':'http://127.0.0.1:3106/',token:config.token}),{mode:0o600});
  await run(adb,['-s',device,'push',credentials,external]);await fs.unlink(credentials);
  const performance=await run(adb,['-s',device,'shell','am','instrument','-w','-r','-e','ownedDesktopFixture',':98',
   ...privateNetwork?['-e','authorizedTemporaryNode','tars-agent-acceptance-android']:[],
   ...sustained?['-e','sustainedDurationMs',String(sustained)]:[],
   '-e','class','com.tars.agent.mobile.NativeVideoPerformanceTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:180000+sustained,maxBuffer:4*1024*1024});
  await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private-performance.log':'product-native-video-performance.log'),performance.stdout+performance.stderr);

  const metrics=await run(adb,['-s',device,'shell','run-as','com.tars.agentremote','cat','files/product-native-video-performance.json']).catch(()=>{throw new Error('Production interaction gate failed before metrics; inspect performance log')});
  const verified={performancePassed:performance.stdout.includes('OK (1 test)'),functional:JSON.parse(receipt.stdout),performance:JSON.parse(metrics.stdout),graphicsRenderer:graphics};
  await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private-result.json':'product-native-video-result.json'),JSON.stringify(verified,null,2)+'\n');
  const timing=await run(adb,['-s',device,'shell','run-as','com.tars.agentremote','cat','files/product-native-video-gfx.txt']);
  await fs.writeFile(path.join(config.state,privateNetwork?'product-native-video-private-gfx.txt':'product-native-video-gfx.txt'),timing.stdout);
  if(sustained){const endurance=await run(adb,['-s',device,'shell','run-as','com.tars.agentremote','cat','files/product-native-sustained.json']);await fs.writeFile(path.join(config.state,'product-native-sustained.json'),endurance.stdout);}
  if(!performance.stdout.includes('OK (1 test)'))throw new Error('Production frame clock video/animation gate failed; inspect private acceptance log');
 }
 console.log(process.env.TARS_TEST_MEDIA_FAULT==='fingerprint'?'Untrusted product video rejected; trusted compatibility remained usable.':'Real product native video, compositor touch and same-lease compatibility switching passed on isolated :98.');
}finally{
 let cleanupError;
 if(served)try{await sudoServe(['--https=8443','off'])}catch(error){cleanupError=error}
 if(!animationExisted)await fs.unlink(animation).catch(()=>{});
 await fs.unlink(credentials).catch(()=>{});await run(adb,['-s',device,'shell','rm','-f',external]).catch(()=>{});
 const exited=new Promise(resolve=>fixture.once('exit',resolve));fixture.kill();let timer;
 await Promise.race([exited,new Promise(resolve=>timer=setTimeout(resolve,5000))]);clearTimeout(timer);if(fixture.exitCode===null)fixture.kill('SIGKILL');
 if(cleanupError)throw cleanupError;
}
