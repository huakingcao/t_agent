import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned isolated desktop required');
const config=await loadConfig(),run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5556';
const optimized=process.env.TARS_TEST_OPTIMIZED_NATIVE==='true';
if(optimized&&(await run(adb,['-s',device,'shell','su','0','id','-u'])).stdout.trim()!=='0')throw new Error('Optimized screenshots require the owned rooted emulator');
const metadata=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json')));
if(metadata.display!==':98')throw new Error('Refusing non-owned desktop');process.kill(metadata.pid,0);
const command=async args=>(await run(adb,['-s',device,...args],{timeout:180000,maxBuffer:8*1024*1024})).stdout;
const original={size:await command(['shell','wm','size']),density:await command(['shell','wm','density']),font:(await command(['shell','settings','get','system','font_scale'])).trim()};
const profiles=[{name:'compact',size:'1080x2340',density:540,font:1},{name:'compact-largest',size:'1080x2340',density:540,font:2},{name:'xiaomi-ratio',size:'1080x2340',density:480,font:1},{name:'landscape',size:'2340x1080',density:480,font:1},{name:'landscape-large',size:'2340x1080',density:480,font:1.3}];
const selected=profiles.filter(p=>!process.env.TARS_LAYOUT_PROFILE||p.name===process.env.TARS_LAYOUT_PROFILE);if(!selected.length)throw new Error('Unknown layout profile');
const shots=['home','devices','settings','network','service-recovery','service-recovery-confirm','phone-list','providers','glm-provider','provider-actions','phone-files','workstation-list','pair','new-task','workstation-model','workstation-effort','task-recovery','history','history-older','history-error','return-home'];
const root=path.join(config.state,'new-client-layout');await fs.mkdir(root,{recursive:true});
const privateFile=path.join(config.state,'desktop-interaction-credentials.json'),external='/sdcard/Android/data/com.tars.agentremote/files/desktop-interaction-credentials.json';
try{
 await command(['reverse','tcp:3101','tcp:3101']);
 for(const profile of selected){
  await command(['shell','wm','size',profile.size]);await command(['shell','wm','density',String(profile.density)]);await command(['shell','settings','put','system','font_scale',String(profile.font)]);
  await fs.writeFile(privateFile,JSON.stringify({endpoint:'http://127.0.0.1:3101/',token:config.token}),{mode:0o600});await command(['push',privateFile,external]);await fs.unlink(privateFile);
  const directory=path.join(root,profile.name);await fs.mkdir(directory,{recursive:true});
  const output=await command(['shell','am','instrument','-w','-r','-e','ownedDesktopFixture',':98','-e','class','com.tars.agent.mobile.NewClientVisualGalleryTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
  await fs.writeFile(path.join(directory,'instrumentation.log'),output);
  if(!output.includes('OK (1 test)'))throw new Error('New native layout failed: '+profile.name+'; inspect private log');
  for(const shot of shots){const result=await run(adb,['-s',device,'exec-out',...optimized?['su','0','cat','/data/user/0/com.tars.agentremote/files/new-gallery-'+shot+'.png']:['run-as','com.tars.agentremote','cat','files/new-gallery-'+shot+'.png']],{encoding:'buffer',maxBuffer:8*1024*1024});await fs.writeFile(path.join(directory,shot+'.png'),result.stdout);}
  console.log('Passed new native measured glyph/physical touch gallery:',profile.name,shots.length,'screens');
 }
 await fs.writeFile(path.join(root,'report.json'),JSON.stringify({profiles:selected,shots,physicalTouches:true,legacyLauncher:false,limitations:'Owned emulator configurations; additional desktop/media/files and actual hardware gates remain separate.'},null,2));
}finally{
 await fs.unlink(privateFile).catch(()=>{});await command(['shell','rm','-f',external]).catch(()=>{});
 await command(['shell','wm','size',original.size.match(/Override size: (\S+)/)?.[1]||'reset']);await command(['shell','wm','density',original.density.match(/Override density: (\d+)/)?.[1]||'reset']);
 await command(original.font==='null'?['shell','settings','delete','system','font_scale']:['shell','settings','put','system','font_scale',original.font]);
}
