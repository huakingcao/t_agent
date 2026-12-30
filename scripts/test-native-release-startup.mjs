// Fresh, fully shrunk native release on a disposable emulator. No workstation/model account is used.
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
const run=promisify(execFile),device='emulator-5558';
if(process.env.TARS_TEST_FRESH_NATIVE_EMULATOR!==device)throw new Error('Explicit disposable fresh emulator-5558 required; never use the paired emulator or a physical phone');
const sdk=process.env.ANDROID_HOME||'/home/tars/Android/Sdk',adb=path.join(sdk,'platform-tools/adb');
const apk=path.resolve(process.env.TARS_TEST_NATIVE_RELEASE_APK||'.state/native-client-smoke-signed.apk');
const resultDirectory=path.resolve('.state/native-release-startup');await fs.mkdir(resultDirectory,{recursive:true});
async function command(args){return (await run(adb,['-s',device,...args],{timeout:45000,maxBuffer:8*1024*1024})).stdout;}
// ADB transport comes online before PackageManager can safely uninstall/install.
// Wait for the disposable system to finish booting before altering its packages.
const bootDeadline=Date.now()+120000;
let booted=false;
while(Date.now()<bootDeadline){
 if((await command(['shell','getprop','sys.boot_completed']).catch(()=>'' )).trim()==='1'){booted=true;break;}
 await new Promise(resolve=>setTimeout(resolve,1000));
}
if(!booted)throw new Error('Disposable release emulator did not finish booting');
await fs.access(apk);
const manifest=(await run(path.join(sdk,'build-tools/36.1.0/aapt2'),['dump','xmltree',apk,'--file','AndroidManifest.xml'])).stdout;
if(!manifest.includes('com.tars.agent.mobile.AgentActivity')||/MainActivity|LegacyActivity|MediaSurfacePocActivity|E: profileable|android:debuggable[^\n]*=true/.test(manifest))throw new Error('A fully optimized native release artifact is required');
await run('java',['-jar',path.join(sdk,'build-tools/36.1.0/lib/apksigner.jar'),'verify',apk]);
const actualAvd=(await command(['emu','avd','name'])).split('\n')[0].trim();
if(actualAvd!=='TarsAgentReleaseSmoke'){
 if(process.env.TARS_TEST_SIGNED_AUDIO_FIXTURE!=='private-pulse'||actualAvd!=='HkAagentSignedAudioApi30')throw Error('Owned release emulator required');
 const owned=JSON.parse(await fs.readFile('.state/audio-1.2/fixture-owned.json','utf8'));
 if(owned.avd!==actualAvd||owned.port!=='5558'||!(await fs.readFile('/proc/'+owned.emulator+'/comm','utf8')).startsWith('qemu-system')||(await command(['shell','getprop','ro.build.version.sdk'])).trim()!=='30')throw Error('Exact owned signed audio emulator required');
}
const exists=await command(['shell','pm','list','packages','com.tars.agentremote']);if(exists.includes('package:com.tars.agentremote'))await command(['uninstall','com.tars.agentremote']);
const installedWebView=await command(['shell','pm','list','packages','com.google.android.webview']);
const wasDisabled=(await command(['shell','pm','list','packages','-d'])).includes('package:com.google.android.webview');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function snapshot(){await command(['shell','uiautomator','dump','/sdcard/tars-native-release.xml']);return command(['shell','cat','/sdcard/tars-native-release.xml']);}
function nodes(source){return [...source.matchAll(/<node\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)].map(match=>{
 const row=Object.fromEntries([...match[0].matchAll(/([\w-]+)=(["'])(.*?)\2/gs)].map(attribute=>[attribute[1],attribute[3]]));
 const bounds=row.bounds?.match(/\d+/g)?.map(Number);return {...row,center:bounds&&[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2]};
});}
async function visible(label){
 const deadline=Date.now()+20000;
 while(Date.now()<deadline){const source=await snapshot(),row=nodes(source).find(row=>row.text===label||row['content-desc']===label);if(row)return row;await wait(200)}
 throw new Error('Release control unavailable: '+label);
}
async function click(label){const row=await visible(label);if(!row.center)throw new Error('Missing release control coordinates');await command(['shell','input','tap',...row.center.map(value=>String(Math.round(value)))]);}
async function scrollClick(label){
 for(let index=0;index<8;index++){const row=nodes(await snapshot()).find(row=>(row.text===label||row['content-desc']===label)&&row.center&&row.center[1]>0&&row.center[1]<2200);if(row){await command(['shell','input','tap',...row.center.map(value=>String(Math.round(value)))]);return};await command(['shell','input','swipe','540','1800','540','750','300']);}
 throw new Error('Release scroll control unavailable: '+label);
}
async function screenshot(name){const output=await run(adb,['-s',device,'exec-out','screencap','-p'],{encoding:'buffer',maxBuffer:8*1024*1024});await fs.writeFile(path.join(resultDirectory,name+'.png'),output.stdout);}
try{
 if(installedWebView.includes('package:')&&!wasDisabled)await command(['shell','pm','disable-user','--user','0','com.google.android.webview']);
 await command(['install',apk]);
 await command(['shell','am','start','-W','-n','com.tars.agentremote/com.tars.agent.mobile.AgentActivity']);
 await visible('三个独立工作空间');await screenshot('fresh-home');
 await click('手机');await visible('还没有本地任务。配置手机模型后即可开始。');await screenshot('unpaired-phone');
 await click('手机模型与 Key');await visible('手机独立模型与 Key');await click('GLM');
 await visible('直连智谱通用 API；Coding Plan 套餐不适用于此独立客户端');await screenshot('glm-config');
 // A missing key must be rejected locally rather than contacting a provider.
 await scrollClick('保存手机 Key');await visible('首次配置请输入手机 API Key，保存后即可创建本地任务。');
 await command(['shell','input','keyevent','4']);
 await click('手机工作文件与附件');await visible('手机工作文件');await screenshot('empty-phone-files');
 await command(['shell','input','keyevent','4']);
 await click('开发机');await visible('配对开发机');await click('配对开发机');await visible('工作台配对密钥');await screenshot('unpaired-workstation');
 await command(['shell','input','keyevent','4']);
 await click('连接与设置');await visible('应用内私有组网');await screenshot('fresh-network-settings');
 await command(['shell','input','keyevent','4']);
 await command(['shell','am','force-stop','com.tars.agentremote']);
 await command(['shell','am','start','-W','-n','com.tars.agentremote/com.tars.agent.mobile.AgentActivity']);await visible('三个独立工作空间');
 const processes=await command(['shell','ps','-A']);if(/webview.*sandboxed_process|com\.tars\.agentremote:sandboxed_process/.test(processes))throw new Error('Native startup spawned a WebView renderer');
 const report={scope:'fresh signed fully shrunk native release; no workstation/provider authentication',apkSha256:createHash('sha256').update(await fs.readFile(apk)).digest('hex'),bytes:(await fs.stat(apk)).size,device,webViewDisabled:installedWebView.includes('package:'),freshHome:true,unpairedPhone:true,providerSettings:true,localFiles:true,workstationPairing:true,networkSettings:true,coldRestart:true,productAcceptance:false};
 await fs.writeFile(path.join(resultDirectory,'result.json'),JSON.stringify(report,null,2)+'\n');console.log('Fresh signed native release startup/settings/files/restart passed without WebView. Full online and performance acceptance remain separate.');
}finally{
 if(installedWebView.includes('package:')&&!wasDisabled)await command(['shell','pm','enable','com.google.android.webview']).catch(()=>{});
 await command(['shell','rm','-f','/sdcard/tars-native-release.xml']).catch(()=>{});
}
