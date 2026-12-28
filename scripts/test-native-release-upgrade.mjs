// Signed upgrade acceptance is restricted to the dedicated disposable emulator.
// Exact signed native desktop acceptance; prepare fresh startup and isolated HTTPS pairing first.
import fs from 'node:fs/promises';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||process.env.TARS_TEST_FRESH_NATIVE_EMULATOR!=='emulator-5558')throw Error('Explicit isolated desktop and disposable emulator required');
const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5558',config=await loadConfig();
const command=async args=>(await run(adb,['-s',device,...args],{timeout:45000,maxBuffer:8*1024*1024})).stdout;
if((await command(['emu','avd','name'])).split('\n')[0].trim()!=='TarsAgentReleaseSmoke')throw Error('Owned emulator required');
const decode=s=>s.replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
async function nodes(){await command(['shell','uiautomator','dump','/sdcard/signed-online.xml']);const xml=await command(['shell','cat','/sdcard/signed-online.xml']);return [...xml.matchAll(/<node\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)].map(m=>Object.fromEntries([...m[0].matchAll(/([\w-]+)="(.*?)"/gs)].map(a=>[a[1],decode(a[2])])))}
async function find(label,timeout=30000){const deadline=Date.now()+timeout;while(Date.now()<deadline){const rows=await nodes();const hint=rows.find(r=>r.text==='Got it');if(hint){await tap(hint);continue;}const row=rows.find(r=>r.text===label||r['content-desc']===label);if(row)return row;await new Promise(r=>setTimeout(r,250));}throw Error('Missing control '+label)}
async function tap(row){const b=row.bounds?.match(/\d+/g)?.map(Number);if(!b||b[3]===b[1])throw Error('Unplaced control');await command(['shell','input','tap',String(Math.round((b[0]+b[2])/2)),String(Math.round((b[1]+b[3])/2))]);}
const click=async label=>tap(await find(label));
async function scrollClick(label){
 const size=(await command(['shell','wm','size'])).match(/(\d+)x(\d+)/);if(!size)throw Error('Missing disposable display size');
 const width=Number(size[1]),height=Number(size[2]);
 for(let attempt=0;attempt<10;attempt++){
  const row=(await nodes()).find(r=>r.text===label||r['content-desc']===label);
  const bounds=row?.bounds?.match(/\d+/g)?.map(Number);
  if(bounds&&bounds[3]>bounds[1]&&bounds[1]>=0&&bounds[3]<=height){await tap(row);return;}
  await command(['shell','input','swipe',String(Math.round(width*.5)),String(Math.round(height*.8)),String(Math.round(width*.5)),String(Math.round(height*.35)),'300']);
 }
 throw Error('Unreachable signed release scroll control '+label);
}
async function field(label,text,clear=false){const rows=await nodes();const labelRow=rows.find(r=>r.text===label);const inputs=rows.filter(r=>r.class==='android.widget.EditText');const point=labelRow?.bounds?.match(/\d+/g)?.map(Number);if(!point)throw Error('Missing visible field label '+label);const input=inputs.map(r=>({r,b:r.bounds?.match(/\d+/g)?.map(Number)})).filter(v=>v.b&&v.b[3]>v.b[1]).sort((a,b)=>Math.abs((a.b[1]+a.b[3]-point[1]-point[3])/2)-Math.abs((b.b[1]+b.b[3]-point[1]-point[3])/2))[0]?.r;if(!input)throw Error('Missing editable '+label);await tap(input);await new Promise(r=>setTimeout(r,400));if(clear){await command(['shell','input','keycombination','-t','300','113','29']);await new Promise(r=>setTimeout(r,300));}await command(['shell','input','text',text.replaceAll(' ','%s')]);await command(['shell','input','keyevent','4']);}


const old=process.env.TARS_TEST_NATIVE_BASELINE_APK,next=process.env.TARS_TEST_NATIVE_RELEASE_APK;if(!old||!next)throw Error('Explicit released baseline and exact signed candidate APKs required');
const {createHash}=await import('node:crypto');
if(createHash('sha256').update(await fs.readFile(old)).digest('hex')!=='30800ab91c0276dd098241dc1c74c822c2ffa9ba7cc2aac9276002df446329f3')throw Error('Released upgrade baseline hash mismatch');
await command(['uninstall','com.tars.agentremote']);await command(['install',old]);
await command(['shell','am','start','-W','-n','com.tars.agentremote/com.tars.agent.mobile.AgentActivity']);await find('三个独立工作空间');
await click('连接与设置');await field('开发机HTTPS地址','https://tars-system-product-name.tail83106a.ts.net:8443/',true);await click('保存工作机地址');
await click('开发机');await click('配对开发机');await field('工作台配对密钥',config.token);await click('配对');await find('开发机已配对',60000);await command(['shell','input','keyevent','4']);
await click('选择工作电脑');await click('重命名');await scrollClick('新的电脑名称');await field('新的电脑名称','Owned-Ubuntu',true);await scrollClick('保存电脑名称');await find('当前 · Owned-Ubuntu');await command(['shell','input','keyevent','4']);
await click('选择工作电脑');await scrollClick('电脑名称');await field('电脑名称','Owned-Windows');await scrollClick('电脑Tailscale HTTPS地址');await field('电脑Tailscale HTTPS地址','https://owned-windows.tail83106a.ts.net/');await scrollClick('添加工作电脑');await scrollClick('连接 · Owned-Windows');await find('当前电脑：Owned-Windows');
await click('开发机');await click('新建开发机任务');await field('开发机工作目录','/owned-upgrade-work');await scrollClick('开发机任务内容');await field('开发机任务内容','SIGNED_UPGRADE_DRAFT');await command(['shell','input','keyevent','4']);
await command(['shell','am','force-stop','com.tars.agentremote']);
const prefs='/data/user/0/com.tars.agentremote/shared_prefs/';
async function records(){const data={};for(const file of ['mobile-host-v3.xml','workstations-v1.xml'])data[file]=await command(['shell','su','0','cat',prefs+file]);return data;}
const before=await records();if(!before['workstations-v1.xml'].includes('Owned-Ubuntu')||!before['workstations-v1.xml'].includes('Owned-Windows')||!before['mobile-host-v3.xml'].includes('SIGNED_UPGRADE_DRAFT')||!before['mobile-host-v3.xml'].includes('cookie:'))throw Error('Old signed release did not persist requested records');
await command(['install','-r',next]);const afterInstall=await records();for(const [name,data] of Object.entries(before))if(afterInstall[name]!==data)throw Error('Upgrade changed stored '+name);
await command(['shell','am','start','-W','-n','com.tars.agentremote/com.tars.agent.mobile.AgentActivity']);await find('HkAagent');await find('我的电脑 · 2 台');
await click('开发机');await find('当前电脑：Owned-Windows');await click('新建开发机任务');await find('/owned-upgrade-work');await find('SIGNED_UPGRADE_DRAFT');await command(['shell','input','keyevent','4']);
await click('选择工作电脑');await scrollClick('连接 · Owned-Ubuntu');await click('桌面');await find('远程桌面');await new Promise(r=>setTimeout(r,8000));const image=await run(adb,['-s',device,'exec-out','screencap','-p'],{encoding:'buffer',maxBuffer:12*1024*1024});await fs.writeFile('.state/usability-1.0/signed-upgrade-paired-desktop.png',image.stdout);await run('python3',['-c',"from PIL import Image;im=Image.open('.state/usability-1.0/signed-upgrade-paired-desktop.png').convert('RGB');n=sum(max(abs(r-170),abs(g-102),abs(b-34))<18 or max(abs(r-34),abs(g-102),abs(b-170))<18 for r,g,b in im.getdata());assert n>1500,n"]);
const final=await records();if(!final['mobile-host-v3.xml'].includes('SIGNED_UPGRADE_DRAFT'))throw Error('Other computer draft was lost');
await fs.writeFile('.state/usability-1.0/signed-upgrade-result.json',JSON.stringify({baselineSha256:createHash('sha256').update(await fs.readFile(old)).digest('hex'),apkSha256:createHash('sha256').update(await fs.readFile(next)).digest('hex'),device,realSignedUpgrade:true,twoComputersRetained:true,lastSelectedRetained:true,perComputerDraftRetained:true,encryptedPairingUsable:true,storedRecordsUnchangedAtInstall:true},null,2)+'\n');
console.log('Signed 0.4.0 to HkAagent 1.0 upgrade preserved two computers, selection, draft and usable encrypted pairing.');
