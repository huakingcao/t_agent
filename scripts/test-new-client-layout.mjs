import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {loadConfig,ROOT} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned isolated desktop required');
const config=await loadConfig(),run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5556';
const optimized=process.env.TARS_TEST_OPTIMIZED_NATIVE==='true';
const suite=process.env.TARS_LAYOUT_SUITE||'entry';
if(!['entry','desktop'].includes(suite))throw new Error('Unknown native layout suite');
const buildIdentity={};
for(const [packageId,file] of [
 ['com.tars.agentremote',`android/client/build/outputs/apk/${optimized?'benchmark':'debug'}/client-${optimized?'benchmark':'debug'}.apk`],
 ['com.tars.agentremote.test',`android/client/build/outputs/apk/androidTest/${optimized?'benchmark':'debug'}/client-${optimized?'benchmark':'debug'}-androidTest.apk`]
]){
 const expected=createHash('sha256').update(await fs.readFile(path.join(ROOT,file))).digest('hex');
 const location=(await run(adb,['-s',device,'shell','pm','path',packageId])).stdout.trim();
 if(!/^package:\/data\/app\/[A-Za-z0-9_~+./=-]+\/base\.apk$/.test(location))throw new Error('Expected one owned native acceptance APK');
 const actual=(await run(adb,['-s',device,'shell','sha256sum',location.slice(8)])).stdout.split(/\s/)[0];
 if(actual!==expected)throw new Error('Installed layout build differs from the artifact under test');
 buildIdentity[packageId]={file,sha256:actual};
}
buildIdentity.sourceCommit=(await run('git',['rev-parse','HEAD'],{cwd:ROOT})).stdout.trim();
buildIdentity.uncommittedChanges=(await run('git',['status','--porcelain'],{cwd:ROOT})).stdout.trim().length>0;
if(optimized&&(await run(adb,['-s',device,'shell','su','0','id','-u'])).stdout.trim()!=='0')throw new Error('Optimized screenshots require the owned rooted emulator');
const metadata=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json')));
if(metadata.display!==':98')throw new Error('Refusing non-owned desktop');process.kill(metadata.pid,0);
const animation=path.join(metadata.state,'animate');
const animationExisted=await fs.access(animation).then(()=>true,()=>false);
const command=async args=>(await run(adb,['-s',device,...args],{timeout:180000,maxBuffer:8*1024*1024})).stdout;
const original={size:await command(['shell','wm','size']),density:await command(['shell','wm','density']),font:(await command(['shell','settings','get','system','font_scale'])).trim(),animator:(await command(['shell','settings','get','global','animator_duration_scale'])).trim()};
const profiles=[{name:'compact',size:'1080x2340',density:540,font:1},{name:'compact-largest',size:'1080x2340',density:540,font:2},{name:'xiaomi-ratio',size:'1080x2340',density:480,font:1},{name:'regular-393',size:'1080x2340',density:440,font:1},{name:'wide-480',size:'1440x3120',density:480,font:1},{name:'landscape',size:'2340x1080',density:480,font:1},{name:'landscape-large',size:'2340x1080',density:480,font:1.3},{name:'reduced-motion',size:'1080x2340',density:480,font:1,animator:'0'}];
const selected=profiles.filter(p=>!process.env.TARS_LAYOUT_PROFILE||p.name===process.env.TARS_LAYOUT_PROFILE);if(!selected.length)throw new Error('Unknown layout profile');
const shots=suite==='desktop'?['fullscreen-hidden','fullscreen-tools','audio','audio-volume','quality','display-modes','keyboard','keyboard-letters','keyboard-functions','keyboard-shortcuts','keyboard-ime','windowed']:['home','devices','settings','network','service-recovery','service-recovery-confirm','phone-list','providers','glm-provider','provider-actions','phone-files','workstation-list','pair','new-task','workstation-model','workstation-effort','task-recovery','history','history-older','history-error','return-home'];
const root=path.join(config.state,suite==='desktop'?'desktop-client-layout':'new-client-layout');await fs.mkdir(root,{recursive:true});
await fs.rm(path.join(root,'report.json'),{force:true});
const privateFile=path.join(config.state,'desktop-interaction-credentials.json'),external='/sdcard/Android/data/com.tars.agentremote/files/desktop-interaction-credentials.json';
try{
 if(suite==='desktop')await fs.writeFile(animation,'');
 await command(['reverse','tcp:3101','tcp:3101']);
 for(const profile of selected){
  await command(['shell','wm','size',profile.size]);await command(['shell','wm','density',String(profile.density)]);await command(['shell','settings','put','system','font_scale',String(profile.font)]);
  const animator=profile.animator??original.animator;
  await command(animator==='null'?['shell','settings','delete','global','animator_duration_scale']:['shell','settings','put','global','animator_duration_scale',animator]);
  await fs.writeFile(privateFile,JSON.stringify({endpoint:'http://127.0.0.1:3101/',token:config.token}),{mode:0o600});await command(['push',privateFile,external]);await fs.unlink(privateFile);
  const directory=path.join(root,profile.name);await fs.rm(directory,{recursive:true,force:true});await fs.mkdir(directory,{recursive:true});
  const output=await command(['shell','am','instrument','-w','-r','-e','ownedDesktopFixture',':98','-e','class','com.tars.agent.mobile.'+(suite==='desktop'?'DesktopVisualGalleryTest':'NewClientVisualGalleryTest'),'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
  await fs.writeFile(path.join(directory,'instrumentation.log'),output);
  if(!output.includes('OK (1 test)')){
   if(suite==='desktop'){
    const originalError=await run(adb,['-s',device,'exec-out',...optimized?['su','0','cat','/data/user/0/com.tars.agentremote/files/desktop-gallery-original-error.txt']:['run-as','com.tars.agentremote','cat','files/desktop-gallery-original-error.txt']],{maxBuffer:1024*1024}).catch(()=>null);
    if(originalError)await fs.writeFile(path.join(directory,'original-error.txt'),originalError.stdout);
    const failure=await run(adb,['-s',device,'exec-out',...optimized?['su','0','cat','/data/user/0/com.tars.agentremote/files/desktop-gallery-failure.png']:['run-as','com.tars.agentremote','cat','files/desktop-gallery-failure.png']],{encoding:'buffer',maxBuffer:8*1024*1024}).catch(()=>null);
    if(failure)await fs.writeFile(path.join(directory,'failure.png'),failure.stdout);
   }
   throw new Error('New native layout failed: '+profile.name+'; inspect private log');
  }
  for(const shot of shots){const artifact=(suite==='desktop'?'desktop-gallery-':'new-gallery-')+shot+'.png';const result=await run(adb,['-s',device,'exec-out',...optimized?['su','0','cat','/data/user/0/com.tars.agentremote/files/'+artifact]:['run-as','com.tars.agentremote','cat','files/'+artifact]],{encoding:'buffer',maxBuffer:8*1024*1024});await fs.writeFile(path.join(directory,shot+'.png'),result.stdout);}
  console.log('Passed new native measured glyph/physical touch gallery:',profile.name,shots.length,'screens');
  await fs.writeFile(path.join(directory,'profile.json'),JSON.stringify(profile,null,2)+'\n');
 }
 await fs.writeFile(path.join(root,'report.json'),JSON.stringify({suite,buildIdentity,profiles:selected,shots,physicalTouches:true,legacyLauncher:false,limitations:'Owned emulator configurations; media performance, complete file workflows and actual hardware gates remain separate.'},null,2));
}finally{
 if(suite==='desktop'&&!animationExisted)await fs.rm(animation,{force:true});
 await fs.unlink(privateFile).catch(()=>{});await command(['shell','rm','-f',external]).catch(()=>{});
 await command(['shell','wm','size',original.size.match(/Override size: (\S+)/)?.[1]||'reset']);await command(['shell','wm','density',original.density.match(/Override density: (\d+)/)?.[1]||'reset']);
 await command(original.font==='null'?['shell','settings','delete','system','font_scale']:['shell','settings','put','system','font_scale',original.font]);
  await command(original.animator==='null'?['shell','settings','delete','global','animator_duration_scale']:['shell','settings','put','global','animator_duration_scale',original.animator]);
}
