// Actual emulator touch navigation + measured glyph bounds, across screen/font configurations.
import fs from 'node:fs/promises';import path from 'node:path';import {execFileSync} from 'node:child_process';import {ROOT,loadConfig} from '../src/config.mjs';
const config=await loadConfig(),device=process.env.TARS_TEST_ANDROID_DEVICE||'emulator-5556',adb=path.join(process.env.ANDROID_HOME||'/home/tars/Android/Sdk','platform-tools','adb');
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||!device.startsWith('emulator-'))throw new Error('Require an owned isolated desktop and emulator');
const metadata=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json')));if(metadata.display!==':98')throw new Error('Require isolated :98');
const run=args=>{try{return execFileSync(adb,['-s',device,...args],{encoding:'utf8',timeout:240000});}catch{throw new Error('Layout acceptance ADB operation failed; arguments omitted to protect authentication');}};
const previous={size:run(['shell','wm','size']),density:run(['shell','wm','density']),font:run(['shell','settings','get','system','font_scale']).trim()};
const results=path.join(config.state,'layout-results-030');await fs.mkdir(results,{recursive:true});
const response=await fetch('http://127.0.0.1:3097/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:config.token})});if(!response.ok)throw new Error('Fixture authentication failed');const cookie=response.headers.get('set-cookie').split(';')[0];
const invoke=method=>run(['shell','am','instrument','-w','-e','class','com.tars.agentremote.NativeClientTest#'+method,'-e','nativeEndpoint','http://127.0.0.1:3101/','-e','pairCookie',cookie,'-e','workDirectory',ROOT,'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
const profiles=[{name:'xiaomi-ratio-default',size:'1080x2340',density:480,font:1},{name:'xiaomi-ratio-large',size:'1080x2340',density:480,font:1.3},{name:'compact-largest',size:'1080x2340',density:540,font:2},{name:'landscape-default',size:'2340x1080',density:480,font:1},{name:'landscape-large',size:'2340x1080',density:480,font:1.3}];
const selectedProfiles=profiles.filter(p=>!process.env.TARS_LAYOUT_PROFILE||p.name===process.env.TARS_LAYOUT_PROFILE);if(!selectedProfiles.length)throw new Error('Unknown layout profile');
const shots=['home','sessions','history','new-task','model-choice','effort-choice','files','tools','desktop','desktop-bottom','desktop-quality','desktop-resolution','desktop-controls','fullscreen','fullscreen-input','browser','approval','pdf','settings','settings-input','restart-confirm','disconnect-confirm','connection','history-error','local-list','local-provider','local-chat','local-files','local-approval'];
try{
 run(['shell','settings','put','global','http_proxy',':0']);for(const port of [3101,3098])run(['reverse','tcp:'+port,'tcp:'+port]);
 const quality=invoke('nativeQualityHysteresisAndIdleExclusion');if(!quality.includes('OK (1 test)'))throw new Error('Quality policy failed');await fs.writeFile(path.join(results,'quality-policy.log'),quality);
 const labels=invoke('nativeActionLabelsFitAtEverySupportedWidthAndFontScale');await fs.writeFile(path.join(results,'labels.log'),labels);if(!labels.includes('OK (1 test)'))throw new Error('Action label matrix failed');
 for(const profile of selectedProfiles){
  run(['shell','wm','size',profile.size]);run(['shell','wm','density',String(profile.density)]);run(['shell','settings','put','system','font_scale',String(profile.font)]);
  const dir=path.join(results,profile.name);await fs.mkdir(dir,{recursive:true});const output=invoke('nativeVisualGallery');await fs.writeFile(path.join(dir,'instrumentation.log'),output);
  if(!output.includes('OK (1 test)'))throw new Error('Native layout/physical touch gallery failed: '+profile.name);
  for(const shot of shots){try{const bytes=execFileSync(adb,['-s',device,'shell','run-as','com.tars.agentremote','cat','files/visual-'+shot+'.png']);await fs.writeFile(path.join(dir,shot+'.png'),bytes);}catch{throw new Error('Missing visual evidence: '+shot);}}
  console.log('Passed actual touch and text-bound gallery:',profile.name,shots.length,'screens');
 }
 await fs.writeFile(path.join(results,'report.json'),JSON.stringify({profiles:selectedProfiles,shots,actionLabels:144,negativeControl:'shipped fixed-height clipping rejected',touch:'physical injected pointer',limitations:'emulator configurations, not Xiaomi physical device; text bounds are not universal pixel-perfect design proof'},null,2));
}finally{
 const size=previous.size.match(/Override size: (\S+)/)?.[1],density=previous.density.match(/Override density: (\d+)/)?.[1];run(['shell','wm','size',size||'reset']);run(['shell','wm','density',density||'reset']);if(previous.font==='null')run(['shell','settings','delete','system','font_scale']);else run(['shell','settings','put','system','font_scale',previous.font]);
}
