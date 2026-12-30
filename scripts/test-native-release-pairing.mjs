// Pair only the exact signed APK to the owned, trusted HTTPS desktop fixture.
import fs from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {loadConfig} from '../src/config.mjs';

if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||process.env.TARS_TEST_FRESH_NATIVE_EMULATOR!=='emulator-5558')throw Error('Explicit disposable signed emulator required');
const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5558',config=await loadConfig();
async function command(args){try{return (await run(adb,['-s',device,...args],{timeout:45000,maxBuffer:8*1024*1024})).stdout;}catch{throw Error('Signed pairing ADB operation failed; arguments omitted to protect credentials');}}
const avd=(await command(['emu','avd','name'])).split('\n')[0].trim();
if(avd!=='TarsAgentReleaseSmoke'){
 const owned=JSON.parse(await fs.readFile('.state/audio-1.2/fixture-owned.json','utf8'));
 if(process.env.TARS_TEST_SIGNED_AUDIO_FIXTURE!=='private-pulse'||avd!=='HkAagentSignedAudioApi30'||owned.avd!==avd||owned.port!=='5558')throw Error('Owned signed audio emulator required');
 if(!(await fs.readFile('/proc/'+owned.emulator+'/comm','utf8')).startsWith('qemu-system'))throw Error('Owned signed emulator is no longer running');
}
const metadata=JSON.parse(await fs.readFile(config.state+'/isolated-desktop-target.json','utf8'));
if(metadata.display!==':98')throw Error('Owned desktop required');process.kill(metadata.pid,0);
const serve=JSON.parse((await run('tailscale',['serve','status','--json'])).stdout);
if(serve.Web?.['tars-system-product-name.tail83106a.ts.net:8443']?.Handlers?.['/']?.Proxy!=='http://127.0.0.1:3106')throw Error('Trusted owned HTTPS gateway required');
const apk=process.env.TARS_TEST_NATIVE_RELEASE_APK;if(!apk)throw Error('Exact signed APK required');
const expected=createHash('sha256').update(await fs.readFile(apk)).digest('hex');
const location=(await command(['shell','pm','path','com.tars.agentremote'])).trim();
if(!/^package:\/data\/app\/[A-Za-z0-9_~+./=-]+\/base\.apk$/.test(location)||(await command(['shell','sha256sum',location.slice(8)])).split(/\s/)[0]!==expected)throw Error('Installed signed APK mismatch');
await command(['shell','pm','disable-user','--user','0','com.google.android.webview']);
const decode=s=>s.replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
async function nodes(){await command(['shell','uiautomator','dump','/sdcard/signed-pair.xml']);return [...(await command(['shell','cat','/sdcard/signed-pair.xml'])).matchAll(/<node\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)].map(m=>Object.fromEntries([...m[0].matchAll(/([\w-]+)="(.*?)"/gs)].map(a=>[a[1],decode(a[2])])));}
async function find(label,enabled=false){const deadline=Date.now()+60000;while(Date.now()<deadline){const row=(await nodes()).find(r=>(r.text===label||r['content-desc']===label)&&(!enabled||r.enabled!=='false'));if(row)return row;await new Promise(r=>setTimeout(r,250));}throw Error('Signed pairing control unavailable: '+label);}
async function tap(row){const b=row.bounds?.match(/\d+/g)?.map(Number);if(!b||b[3]===b[1])throw Error('Unplaced signed pairing control');await command(['shell','input','tap',String(Math.round((b[0]+b[2])/2)),String(Math.round((b[1]+b[3])/2))]);}
const click=async label=>tap(await find(label,true));
async function field(label,text,clear=false){const rows=await nodes(),labelRow=rows.find(r=>r.text===label),inputs=rows.filter(r=>r.class==='android.widget.EditText');const input=inputs.find(r=>r.text===label||r['content-desc']===label)||inputs.find(r=>labelRow&&r.bounds===labelRow.bounds)||inputs[0];if(!input)throw Error('Signed pairing field unavailable: '+label);await tap(input);if(clear){await command(['shell','input','keyevent','123']);await command(['shell','input','keyevent',...Array(150).fill('67')]);await command(['shell','input','keyevent',...Array(150).fill('112')]);const cleared=(await nodes()).find(r=>r.class==='android.widget.EditText');if(cleared?.text)throw Error('Signed test did not fully clear the multiline endpoint');}await command(['shell','input','text',text.replaceAll(' ','%s')]);await command(['shell','input','keyevent','4']);}
await click('连接与设置');await field('开发机HTTPS地址','https://tars-system-product-name.tail83106a.ts.net:8443/',true);await click('保存工作机地址');
await click('开发机');await click('配对开发机');await field('工作台配对密钥',config.token);await click('配对');await find('开发机已配对');await command(['shell','input','keyevent','4']);
console.log('Exact signed native APK paired with the owned trusted HTTPS workstation; WebView disabled.');
