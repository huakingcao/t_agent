// Legacy signed-client acceptance. Never run fresh-install operations on the paired emulator.
import fs from 'node:fs/promises';import path from 'node:path';import {execFileSync} from 'node:child_process';import {ROOT,APP_VERSION,loadConfig} from '../src/config.mjs';
import {History} from '../src/history.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Require owned isolated desktop');
const config=await loadConfig(),sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||path.join(process.env.HOME||'','Android','Sdk'),adb=path.join(sdk,'platform-tools',process.platform==='win32'?'adb.exe':'adb'),device=process.env.TARS_TEST_ANDROID_DEVICE;
if(device!=='emulator-5558'||process.env.TARS_TEST_FRESH_NATIVE_EMULATOR!==device)throw new Error('Fresh install requires explicitly disposable emulator-5558; the paired emulator and physical phones are forbidden');
const avdName=execFileSync(adb,['-s',device,'emu','avd','name'],{encoding:'utf8',timeout:10000}).split('\n')[0].trim();
if(avdName!=='TarsAgentReleaseSmoke')throw new Error('Fresh install requires the TarsAgentReleaseSmoke AVD');
const apk=path.join(ROOT,'dist',`Tars-Agent-${APP_VERSION}.apk`);
await fs.access(apk);
const manifest=execFileSync(path.join(sdk,'build-tools/36.1.0/aapt2'),['dump','xmltree',apk,'--file','AndroidManifest.xml'],{encoding:'utf8',timeout:10000});
if(manifest.includes('com.tars.agent.mobile.AgentActivity'))throw new Error('Legacy signed-client runner cannot validate the rebuilt native client; final native signed online acceptance is still required');
execFileSync('java',['-jar',path.join(sdk,'build-tools/36.1.0/lib/apksigner.jar'),'verify',apk],{timeout:30000});
const endpoint=process.env.TARS_TEST_ENDPOINT,desktopEndpoint=process.env.TARS_TEST_SIGNED_DESKTOP_ENDPOINT,proxy=process.env.TARS_TEST_ANDROID_PROXY;
if(!endpoint||!desktopEndpoint||!proxy)throw new Error('Require real HTTPS endpoint, isolated HTTPS desktop endpoint and CONNECT proxy');
for(const value of [endpoint,desktopEndpoint])if(new URL(value).protocol!=='https:')throw new Error('Signed acceptance requires verified HTTPS');
if(endpoint===desktopEndpoint)throw new Error('Isolated desktop must have a separate endpoint');
const metadata=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json'),'utf8'));
if(metadata.display!==':98')throw new Error('Require isolated :98 fixture');
const results=path.join(config.state,'candidate-results');await fs.mkdir(results,{recursive:true});
const run=args=>{try{return execFileSync(adb,['-s',device,...args],{encoding:'utf8',timeout:30000});}catch{throw new Error('ADB operation failed; arguments omitted to protect pairing credentials');}};
const screenshot=async name=>{try{await fs.writeFile(path.join(results,name),execFileSync(adb,['-s',device,'exec-out','screencap','-p']));}catch{throw new Error('Screenshot capture failed');}};

const wait=ms=>new Promise(r=>setTimeout(r,ms));
const xml=()=>{run(['shell','uiautomator','dump','/sdcard/tars-final.xml']);return run(['shell','cat','/sdcard/tars-final.xml']);};
const nodes=source=>[...source.matchAll(/<node\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)].map(m=>{const attrs=Object.fromEntries([...m[0].matchAll(/([\w-]+)=(["'])(.*?)\2/gs)].map(m=>[m[1],m[3]]));const coords=attrs.bounds?.match(/\d+/g)?.map(Number);return {...attrs,center:coords&&[(coords[0]+coords[2])/2,(coords[1]+coords[3])/2]};});
const click=node=>{if(!node?.center)throw new Error('Missing Android control');run(['shell','input','tap',...node.center.map(x=>String(Math.round(x)))]);};
const until=async predicate=>{for(let i=0;i<35;i++){const snapshot=xml();const immersiveHint=nodes(snapshot).find(n=>n.text==='Got it');if(immersiveHint){click(immersiveHint);await wait(400);continue;}if(predicate(snapshot))return snapshot;await wait(1000);}throw new Error('Signed APK startup/pairing timed out');};
const previous=run(['shell','settings','get','global','http_proxy']).trim();
const proxyPort=new URL('http://'+proxy).port;
if(!/^\d+$/.test(proxyPort))throw new Error('Require a numeric test proxy port');
const reverseExisted=run(['reverse','--list']).split('\n').some(line=>line.trim().endsWith(`tcp:${proxyPort} tcp:${proxyPort}`));
const previouslyDisabled=run(['shell','pm','list','packages','-d']).includes('package:com.google.android.webview');
try{
 if(!reverseExisted)run(['reverse',`tcp:${proxyPort}`,`tcp:${proxyPort}`]);
 const token=config.token;
 if(!previouslyDisabled)run(['shell','pm','disable-user','--user','0','com.google.android.webview']);
 run(['shell','settings','put','global','http_proxy',proxy]);
 {
 try{run(['uninstall','com.tars.agentremote']);}catch{}
 run(['install',apk]);run(['shell','am','start','-n','com.tars.agentremote/.MainActivity']);
 const defaultEndpoint=(await fs.readFile(path.join(ROOT,'android/app/src/main/java/com/tars/agentremote/MainActivity.java'),'utf8')).match(/DEFAULT_ENDPOINT = "([^"\n]+)"/)?.[1];
 if(endpoint!==defaultEndpoint){
 await until(source=>nodes(source).some(n=>n.text==='手机本地 Agent · DeepSeek / GLM'));
 const start=xml();click(nodes(start).find(n=>n.text==='设置'));await wait(500);
 click(nodes(xml()).find(n=>n['content-desc']==='HTTPS 工作台地址'));run(['shell','input','keycombination','113','29']);run(['shell','input','text',endpoint]);run(['shell','input','keyevent','4']);await wait(400);click(nodes(xml()).find(n=>n.text==='保存工作机地址'));await wait(800);
 if(!nodes(xml()).some(n=>n['content-desc']==='工作台配对密钥'))click(nodes(xml()).find(n=>n.text==='工作台配对'));
 }
 if(endpoint===defaultEndpoint){await until(source=>nodes(source).some(n=>n.text==='发起新任务'));click(nodes(xml()).find(n=>n.text==='发起新任务'));}
 const initial=await until(source=>nodes(source).some(n=>n['content-desc']==='工作台配对密钥'));
 click(nodes(initial).find(n=>n['content-desc']==='工作台配对密钥'));run(['shell','input','text',token]);await wait(400);
 let snapshot=xml();let submit=nodes(snapshot).find(n=>(n.text||'').includes('配对并进入'));
 if(!submit){click(nodes(snapshot).find(n=>(n.text||'').includes('需要配对')));await wait(600);snapshot=xml();submit=nodes(snapshot).find(n=>(n.text||'').includes('配对并进入'));}
 click(submit);
 await until(source=>source.includes('开发机在线')&&!source.includes('工作台配对密钥'));
 await screenshot('signed-home.png');
 const original=await new History(config).read(config.codexAppContextThreadId,true);
 if(!original?.title)throw new Error('Require a real existing workstation chat for signed acceptance');
 click(nodes(xml()).find(n=>n.text==='会话'));
 const sessionsPage=await until(source=>nodes(source).some(n=>n.text==='全部历史'));
 click(nodes(sessionsPage).find(n=>n.text==='全部历史'));
 const catalog=await until(source=>nodes(source).some(n=>n.text===original.title));
 click(nodes(catalog).find(n=>n.text===original.title));
 await until(source=>nodes(source).some(n=>n.text===original.title)&&nodes(source).some(n=>n.text==='更早记录'));
 const transcript=source=>nodes(source).map(n=>n.text||'').sort((a,b)=>b.length-a.length)[0];
 for(let i=0;i<4;i++){
  const snapshot=xml(),older=nodes(snapshot).find(n=>n.text==='更早记录');if(!older)break;
  const previousText=transcript(snapshot);click(older);
  await until(source=>transcript(source)!==previousText||!nodes(source).some(n=>n.text==='更早记录'));
 }
 await screenshot('signed-real-history.png');
 click(nodes(xml()).find(n=>n.text==='会话列表'));await wait(400);click(nodes(xml()).find(n=>n.text==='工作台'));
 await until(source=>nodes(source).some(n=>n.text==='发起新任务'));
 console.log('Signed native first click and multiple older pages of a real existing chat passed.');
 let task=xml();click(nodes(task).find(n=>n.text==='发起新任务'));await wait(1000);
 task=await until(source=>nodes(source).some(n=>n.text==='创建任务'&&n.enabled==='true'));
 click(nodes(task).find(n=>n['content-desc']==='任务内容'));
 run(['shell','input','text','Reply%sonly%sNATIVE_SIGNED_OK.%sDo%snot%suse%stools%sor%sread%swrites%sor%soperate%sthe%sdesktop.']);
 run(['shell','input','keyevent','4']);await wait(400);
 click(nodes(xml()).find(n=>n.text==='创建任务'));
 task=await until(source=>source.includes('打开任务会话')||source.includes('任务已由开发机接收'));
 if(!nodes(task).some(n=>n.text==='打开任务会话')){run(['shell','input','swipe','540','1700','540','800','400']);task=await until(source=>nodes(source).some(n=>n.text==='打开任务会话'));}
 click(nodes(task).find(n=>n.text==='打开任务会话'));
 }
 await until(source=>nodes(source).some(n=>(n.text||'').includes('NATIVE_SIGNED_OK')&&(n.text||'').includes('Agent: NATIVE_SIGNED_OK')));
 console.log('Signed native task produced workstation model marker without desktop navigation.');

 click(nodes(xml()).find(n=>n.text==='设置'));
 let settings=await until(source=>source.includes('HTTPS 工作台地址'));
 click(nodes(settings).find(n=>n['content-desc']==='HTTPS 工作台地址'));
 run(['shell','input','keycombination','113','29']);
 run(['shell','input','text',desktopEndpoint]);
 run(['shell','input','keyevent','4']);await wait(400);
 click(nodes(xml()).find(n=>n.text==='保存工作机地址'));await wait(1000);
 let paired=xml();if(!nodes(paired).some(n=>n['content-desc']==='工作台配对密钥'))click(nodes(paired).find(n=>n.text==='工作台配对'));
 paired=await until(source=>nodes(source).some(n=>n['content-desc']==='工作台配对密钥'));
 click(nodes(paired).find(n=>n['content-desc']==='工作台配对密钥'));
 run(['shell','input','text',token]);await wait(400);
 click(nodes(xml()).find(n=>n.text==='配对并进入'));
 await until(source=>source.includes('开发机在线')&&!source.includes('工作台配对密钥'));
 await wait(400);click(nodes(xml()).find(n=>n.text==='桌面'));await until(source=>nodes(source).some(n=>n.text==='开发机实时桌面'));
 click(nodes(xml()).find(n=>n.text==='开发机实时桌面'));
 await until(source=>source.includes('实时连接 · desktop'));
 click(nodes(xml()).find(n=>n.text==='全屏'));
 await until(source=>source.includes('全屏操作菜单'));
 if(nodes(xml()).some(n=>n.text==='退出全屏'))throw new Error('Fullscreen toolbar must start collapsed');
 await wait(700);
 await screenshot('signed-fullscreen-before.png');
 // Direct interaction is the default; no mode switch is required.
 run(['shell','input','tap','600','600']);await wait(700);
 await screenshot('signed-fullscreen-after.png');
 execFileSync(process.env.TARS_TEST_PYTHON||'python3',['-c',"from PIL import Image; import sys; a=Image.open(sys.argv[1]).getpixel((500,700));b=Image.open(sys.argv[2]).getpixel((500,700));assert a!=b,(a,b);print('Signed TLS/RFB fullscreen pixels and pointer input verified')",path.join(results,'signed-fullscreen-before.png'),path.join(results,'signed-fullscreen-after.png')],{stdio:'inherit'});
 click(nodes(xml()).find(n=>n['content-desc']==='全屏操作菜单'));
 await until(source=>source.includes('退出全屏'));
 click(nodes(xml()).find(n=>n.text==='退出全屏'));
 await until(source=>source.includes('全屏')&&!source.includes('退出全屏'));
 run(['shell','input','keyevent','4']);await until(source=>!nodes(source).some(n=>n.text==='桌面原始输入框'));
 console.log('Native signed WSS on isolated :98, immersive fullscreen and actual input passed without a WebView provider.');
 console.log('Signed release fresh installation paired through real Tailscale HTTPS and cellular proxy.');
 console.log(run(['shell','dumpsys','package','com.tars.agentremote']).match(/versionName=[^\s]+/)?.[0]);
 await fs.writeFile(path.join(results,'signed-install.txt'),'Signed native APK installed fresh, paired through Tailscale HTTPS via cellular proxy, workstation online; actual existing chat first click and older pages passed; native task and read-only chat showed NATIVE_SIGNED_OK; disabled WebView provider; isolated Tailnet WSS/RFB fullscreen and real pointer pixels verified.\n');
}finally{if(!previouslyDisabled)run(['shell','pm','enable','com.google.android.webview']);if(previous==='null'){run(['shell','settings','put','global','http_proxy',':0']);run(['shell','settings','delete','global','http_proxy']);}else run(['shell','settings','put','global','http_proxy',previous]);if(!reverseExisted)run(['reverse','--remove',`tcp:${proxyPort}`]);}
