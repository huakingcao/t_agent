// Exact signed native desktop acceptance; prepare fresh startup and isolated HTTPS pairing first.
import fs from 'node:fs/promises';import path from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||process.env.TARS_TEST_FRESH_NATIVE_EMULATOR!=='emulator-5558')throw Error('Explicit isolated desktop and disposable emulator required');
const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5558',config=await loadConfig();
const command=async args=>(await run(adb,['-s',device,...args],{timeout:45000,maxBuffer:8*1024*1024})).stdout;
const actualAvd=(await command(['emu','avd','name'])).split('\n')[0].trim();
if(actualAvd!=='TarsAgentReleaseSmoke'){
 if(process.env.TARS_TEST_SIGNED_AUDIO_FIXTURE!=='private-pulse'||actualAvd!=='HkAagentSignedAudioApi30')throw Error('Owned release emulator required');
 const owned=JSON.parse(await fs.readFile('.state/audio-1.2/fixture-owned.json','utf8'));
 if(owned.avd!==actualAvd||owned.port!=='5558'||!(await fs.readFile('/proc/'+owned.emulator+'/comm','utf8')).startsWith('qemu-system')||(await command(['shell','getprop','ro.build.version.sdk'])).trim()!=='30')throw Error('Exact owned signed audio emulator required');
}
const decode=s=>s.replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
async function nodes(){await command(['shell','uiautomator','dump','/sdcard/signed-online.xml']);const xml=await command(['shell','cat','/sdcard/signed-online.xml']);return [...xml.matchAll(/<node\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)].map(m=>Object.fromEntries([...m[0].matchAll(/([\w-]+)="(.*?)"/gs)].map(a=>[a[1],decode(a[2])])))}
async function find(label,timeout=30000){const deadline=Date.now()+timeout;while(Date.now()<deadline){const rows=await nodes();const hint=rows.find(r=>r.text==='Got it');if(hint){await tap(hint);continue;}const row=rows.find(r=>r.text===label||r['content-desc']===label);if(row)return row;await new Promise(r=>setTimeout(r,250));}throw Error('Missing control '+label)}
async function tap(row){const b=row.bounds?.match(/\d+/g)?.map(Number);if(!b||b[3]===b[1])throw Error('Unplaced control');await command(['shell','input','touchscreen','tap',String(Math.round((b[0]+b[2])/2)),String(Math.round((b[1]+b[3])/2))]);}
const click=async label=>tap(await find(label));
async function scrollClick(label){
 const size=(await command(['shell','wm','size'])).match(/(\d+)x(\d+)/);if(!size)throw Error('Missing disposable display size');
 const width=Number(size[1]),height=Number(size[2]);
 for(let attempt=0;attempt<10;attempt++){
  const row=(await nodes()).find(r=>r.text===label||r['content-desc']===label);
  const bounds=row?.bounds?.match(/\d+/g)?.map(Number);
  if(bounds&&bounds[3]>bounds[1]&&bounds[1]>=0&&bounds[3]<=height){await tap(row);return;}
  await command(['shell','input','touchscreen','swipe',String(Math.round(width*.5)),String(Math.round(height*.8)),String(Math.round(width*.5)),String(Math.round(height*.35)),'300']);
 }
 throw Error('Unreachable signed release scroll control '+label);
}
async function field(label,text,clear=false){const rows=await nodes();const labelRow=rows.find(r=>r.text===label);const inputs=rows.filter(r=>r.class==='android.widget.EditText');const input=inputs.find(r=>r.text===label||r['content-desc']===label)||inputs.find(r=>labelRow&&r.bounds===labelRow.bounds)||inputs[0];if(!input)throw Error('Missing editable '+label);await tap(input);if(clear)await command(['shell','input','keycombination','113','29']);await command(['shell','input','text',text.replaceAll(' ','%s')]);await command(['shell','input','keyevent','4']);}
const output='.state/native-release-desktop';await fs.mkdir(output,{recursive:true});

async function shot(name){const r=await run(adb,['-s',device,'exec-out','screencap','-p'],{encoding:'buffer',maxBuffer:12*1024*1024});await fs.writeFile(output+'/'+name+'.png',r.stdout);}


const metadata=JSON.parse(await fs.readFile(config.state+'/isolated-desktop-target.json','utf8'));if(metadata.display!==':98')throw Error('Owned display required');process.kill(metadata.pid,0);
const serve=JSON.parse((await run('tailscale',['serve','status','--json'])).stdout);
if(serve.Web?.['tars-system-product-name.tail83106a.ts.net:8443']?.Handlers?.['/']?.Proxy!=='http://127.0.0.1:3106')throw Error('Isolated trusted test gateway required');
if(!(await command(['shell','pm','list','packages','-d'])).includes('package:com.google.android.webview'))throw Error('Disable the disposable emulator WebView provider for native acceptance');
// Online pairing is a separate prerequisite; this runner never opens original workstation chats.
const apk=process.env.TARS_TEST_NATIVE_RELEASE_APK;if(!apk)throw Error('Exact signed release APK required');
const {createHash}=await import('node:crypto');const expected=createHash('sha256').update(await fs.readFile(apk)).digest('hex');
const location=(await command(['shell','pm','path','com.tars.agentremote'])).trim();if(!/^package:\/data\/app\/[A-Za-z0-9_~+./=-]+\/base\.apk$/.test(location))throw Error('Unexpected installed APK path');
if((await command(['shell','sha256sum',location.slice(8)])).split(/\s/)[0]!==expected)throw Error('Installed client differs from the exact signed release');
await click('桌面');
console.log('Exact signed installed identity verified; opening owned desktop.');
await find('远程桌面',60000);
if(!(await nodes()).some(r=>r['content-desc']==='收起桌面工具'))await click('展开桌面工具');
if(process.env.TARS_TEST_SIGNED_AUDIO_FIXTURE==='private-pulse'){
 await click('画质与分辨率');await scrollClick('使用原生视频');
 const deadline=Date.now()+30000;let ready=false;
 while(Date.now()<deadline){if((await nodes()).some(r=>r.text?.startsWith('原生视频：'))){ready=true;break;}}
 if(!ready)throw Error('Actual native video did not become ready before signed audio touch');
 await scrollClick('收起面板');await click('展开桌面工具');
}
await click('全屏操作');await find('展开桌面工具',30000);await shot('signed-fullscreen-before');
const point=JSON.parse((await run('python3',['-c',`from PIL import Image
import json
im=Image.open('.state/native-release-desktop/signed-fullscreen-before.png').convert('RGB');points=set()
for y in range(0,im.height,2):
 for x in range(0,im.width,2):
  r,g,b=im.getpixel((x,y))
  if max(abs(r-170),abs(g-102),abs(b-34))<18 or max(abs(r-34),abs(g-102),abs(b-170))<18:points.add((x,y))
# The generated video can also contain target colors. Find the largest solid
# connected target region rather than combining unrelated video pixels.
regions=[]
while points:
 seed=points.pop();region=[seed];pending=[seed]
 while pending:
  x,y=pending.pop()
  for neighbour in [(x-2,y),(x+2,y),(x,y-2),(x,y+2)]:
   if neighbour in points:points.remove(neighbour);region.append(neighbour);pending.append(neighbour)
 regions.append(region)
region=max(regions,key=len) if regions else []
if len(region)<1500:raise RuntimeError('No actual isolated target pixels')
xs,ys=zip(*region);print(json.dumps({'x':(min(xs)+max(xs))//2,'y':max(ys)-20,'bounds':[min(xs),min(ys),max(xs)+1,max(ys)+1]}))
`])).stdout);
await fs.writeFile(output+'/touch-target.json',JSON.stringify(point));console.log('Injecting owned target touch',point);await command(['shell','input','touchscreen','tap',String(point.x),String(point.y)]);await new Promise(r=>setTimeout(r,1800));console.log('Owned pointer after touch',(await run('xdotool',['getmouselocation'],{env:{...process.env,DISPLAY:':98'}})).stdout.trim());await shot('signed-fullscreen-after');
const pixelResult=await run('python3',['-c',`from PIL import Image
from pathlib import Path
import json
root=Path('.state/native-release-desktop');a=Image.open(root/'signed-fullscreen-before.png').convert('RGB');b=Image.open(root/'signed-fullscreen-after.png').convert('RGB')
bounds=json.loads((root/'touch-target.json').read_text())['bounds'];a=a.crop(bounds);b=b.crop(bounds)
def near(pixel,color):return max(abs(p-c) for p,c in zip(pixel,color))<18
changes=sum((near(p,(170,102,34)) and near(q,(34,102,170))) or (near(p,(34,102,170)) and near(q,(170,102,34))) for p,q in zip(a.getdata(),b.getdata()))
if changes<10000:raise RuntimeError('Direct touch did not change the actual remote target')
print('Actual remote target changed after signed-client touch:',changes)
`]);
console.log(pixelResult.stdout.trim());
if(process.env.TARS_TEST_SIGNED_AUDIO_FIXTURE==='private-pulse'){
 const owned=JSON.parse(await fs.readFile('.state/audio-1.2/fixture-owned.json','utf8'));
 if(owned.avd!=='HkAagentSignedAudioApi30'||owned.port!=='5558'||process.env.PULSE_SERVER!=='unix:'+owned.socket)throw Error('Exact private signed audio fixture required');
 const stageFile=process.env.TARS_TEST_SIGNED_AUDIO_STAGE;
 if(!stageFile||!path.resolve(stageFile).startsWith(path.resolve('.state/audio-1.2/')+path.sep))throw Error('Private audio evidence path required');
 async function stage(name){await fs.writeFile(stageFile,JSON.stringify({stage:name,time:Date.now()}));await new Promise(r=>setTimeout(r,6500));}
 async function toggleAudio(){const row=(await nodes()).find(r=>r['content-desc']==='播放电脑声音');if(!row)throw Error('Signed audio switch unavailable');await tap(row);}
 await click('展开桌面工具');await click('画质与分辨率');await scrollClick('使用原生视频');await scrollClick('收起面板');
 await click('展开桌面工具');await click('电脑声音设置');await find('电脑声音已连接',30000);await stage('signed-playing');
 await toggleAudio();await find('电脑声音已关闭');await stage('signed-muted');
 await toggleAudio();await find('电脑声音已连接',30000);await stage('signed-resumed');
 await scrollClick('收起面板');await command(['shell','input','keyevent','3']);await stage('signed-background');
 await command(['shell','am','start','-W','-n','com.tars.agentremote/com.tars.agent.mobile.AgentActivity']);await find('展开桌面工具',30000);await stage('signed-foreground');
 await click('展开桌面工具');await click('退出全屏');await click('开发机');await stage('signed-closed');await click('桌面');await find('远程桌面',60000);
 if(!(await nodes()).some(r=>r['content-desc']==='收起桌面工具'))await click('展开桌面工具');await click('全屏操作');await find('展开桌面工具');
 await fs.writeFile(stageFile,JSON.stringify({stage:'complete',time:Date.now()}));
}
await click('展开桌面工具');await click('桌面键盘');await find('电脑原始输入');await shot('signed-fullscreen-keyboard');await scrollClick('收起面板');await find('展开桌面工具');await click('展开桌面工具');await click('退出全屏');await find('连接与设置');console.log('Exact signed release direct touch changed the isolated remote target; fullscreen enter/exit passed.');

const sourceCommit=(await run('git',['rev-parse','HEAD'])).stdout.trim();
await fs.writeFile(output+'/result.json',JSON.stringify({apkSha256:expected,sourceCommit,device,desktop:metadata.display,webViewDisabled:true,actualRemoteTargetChanged:true,fullscreenEnterExit:true,scrollableCompleteKeyboard:true,scope:'Exact shrunk signed native client through trusted HTTPS and shaped loopback proxy; embedded VPN and platform cold boot remain separate gates'},null,2)+'\n');
