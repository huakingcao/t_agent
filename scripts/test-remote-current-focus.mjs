// Real desktop input on a disposable X server. Never use the user's display.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {openSync,closeSync} from 'node:fs';
import {promisify} from 'node:util';
import {chromium} from 'playwright';
import {createApp} from '../src/server.mjs';
import {loadConfig} from '../src/config.mjs';
const run=promisify(execFile),wait=ms=>new Promise(r=>setTimeout(r,ms));
const config=await loadConfig(),display=':95',children=[];
const state=await fs.mkdtemp(path.join(config.state,'current-focus-'));
const env={...process.env,DISPLAY:display,WAYLAND_DISPLAY:'',GDK_BACKEND:'x11'};let app,browser;
const start=(exe,args,options={})=>{const log=openSync(path.join(state,exe.replaceAll('/','_')+'.log'),'a');const child=spawn(exe,args,{env,stdio:['ignore',log,log],...options});closeSync(log);children.push(child);return child};
async function until(check,label){for(let i=0;i<80;i++){if(await check())return;await wait(100)}throw Error(label)}
try{
 await assert.rejects(fs.access('/tmp/.X11-unix/X95'),'Disposable display already occupied');
 start('Xvfb',[display,'-screen','0','1280x800x24','-nolisten','tcp','-ac']);
 await until(()=>fs.access('/tmp/.X11-unix/X95').then(()=>true,()=>false),'X server startup');
 const editor=path.join(state,'editor.py'),output=path.join(state,'editor.json');
 await fs.writeFile(editor,`import tkinter as tk,json,sys,os\nr=tk.Tk();r.title('HkAagent Owned Editor');r.geometry('700x450+20+20')\nt=tk.Text(r);t.pack(fill='both',expand=True);t.focus_set();r.clipboard_clear();r.clipboard_append('OWNED_CLIPBOARD_UNCHANGED')\ndef save():\n try:\n  if os.path.exists(sys.argv[1]+'.reset'):t.delete('1.0','end');os.unlink(sys.argv[1]+'.reset')\n  data={'text':t.get('1.0','end-1c'),'clipboard':r.clipboard_get()}\n  with open(sys.argv[1],'w') as f:json.dump(data,f)\n finally:r.after(50,save)\nr.after(50,save);r.mainloop()\n`);
 start('python3',[editor,output]);await until(()=>fs.access(output).then(()=>true,()=>false),'Editor startup');
 app=await createApp({...config,state,desktopDisplay:display,desktopXauthority:null,vncPort:5915});
 // Fail if desktop text accidentally invokes Codex navigation or clipboard tools.
 app.remote.codex={read(){throw Error('Unexpected Codex read')},call(){throw Error('Unexpected Codex navigation')}};
 app.remote.desktop={call(){throw Error('Unexpected local desktop input')}};
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+app.server.address().port;
 const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:config.token})});assert.equal(login.status,200);
 const headers={'Content-Type':'application/json',Cookie:login.headers.get('set-cookie').split(';')[0]};
 async function request(route,data){const r=await fetch(base+route,{method:'POST',headers,body:JSON.stringify(data)});const result=await r.json();assert.equal(r.status,200,JSON.stringify(result));return result}
 const lease=await request('/api/remote/open',{id:'desktop',controllerId:'owned-current-focus-test',seq:1});
 async function focus(title){const found=await run('xdotool',['search','--name',title],{env});const id=found.stdout.trim().split('\n').at(-1);await run('xdotool',['windowfocus','--sync',id],{env});return id}
 async function send(text){return request('/api/remote/text',{lease:lease.lease,text})}
 const editorWindow=await focus('HkAagent Owned Editor');const message='Editor 中文 123\nSecond line\tDone';await send(message);
 await until(async()=>JSON.parse(await fs.readFile(output,'utf8')).text===message,'Editor must receive exact Unicode text');
 assert.equal(JSON.parse(await fs.readFile(output,'utf8')).clipboard,'OWNED_CLIPBOARD_UNCHANGED');
 assert.equal((await run('xdotool',['getwindowfocus'],{env})).stdout.trim(),editorWindow);
 const terminalResult=path.join(state,'terminal.txt');
 const terminal=path.join(state,'terminal.py');
 await fs.writeFile(terminal,`import gi,os\ngi.require_version('Gtk','3.0');gi.require_version('Vte','2.91')\nfrom gi.repository import Gtk,Vte,GLib\nw=Gtk.Window(title='HkAagent Owned Terminal');w.set_default_size(800,500)\nt=Vte.Terminal();w.add(t);w.show_all();t.grab_focus()\nt.spawn_async(Vte.PtyFlags.DEFAULT,os.getcwd(),['/bin/bash','--noprofile','--norc'],None,GLib.SpawnFlags.DEFAULT,None,None,-1,None,None,None)\nGtk.main()\n`);
 start('python3',[terminal]);
 await until(()=>run('xdotool',['search','--onlyvisible','--name','HkAagent Owned Terminal'],{env}).then(()=>true,()=>false),'Private VTE terminal startup');
 const terminalWindow=await focus('HkAagent Owned Terminal');await wait(300);
 await send(`printf '%s' 'Terminal 中文 123' > '${terminalResult}'\n`);
 await until(()=>fs.readFile(terminalResult,'utf8').then(v=>v==='Terminal 中文 123',()=>false),'Terminal must execute typed command');
 assert.equal((await run('xdotool',['getwindowfocus'],{env})).stdout.trim(),terminalWindow);
 browser=await chromium.launch({headless:false,executablePath:config.browserExecutable,env,args:['--no-sandbox']});
 const page=await browser.newPage();await page.setContent('<title>HkAagent Owned Browser</title><textarea id="input" autofocus style="width:600px;height:300px"></textarea>');
 await until(()=>run('xdotool',['search','--onlyvisible','--name','HkAagent Owned Browser'],{env}).then(()=>true,()=>false),'Browser window startup');
 await focus('HkAagent Owned Browser');await page.locator('#input').click();await send('Browser 中文 123\nNext');
 await until(()=>page.locator('#input').inputValue().then(v=>v==='Browser 中文 123\nNext'),'Browser must receive Unicode text');
 assert.equal(JSON.parse(await fs.readFile(output,'utf8')).text,message,'Previous editor must remain unchanged');
 assert.equal(JSON.parse(await fs.readFile(output,'utf8')).clipboard,'OWNED_CLIPBOARD_UNCHANGED');
 const next=await request('/api/remote/open',{id:'desktop',controllerId:'owned-current-focus-test',seq:2});
 const stale=await fetch(base+'/api/remote/text',{method:'POST',headers,body:JSON.stringify({lease:lease.lease,text:'MUST_NOT_APPEAR'})});assert.ok(stale.status>=400);
 assert.equal(await page.locator('#input').inputValue(),'Browser 中文 123\nNext');
 await request('/api/remote/close',{controllerId:'owned-current-focus-test',seq:2,lease:next.lease});
 const cases=['editor exact Unicode/tab/newline','real terminal command','real browser field','focus retained','clipboard unchanged','previous window unchanged','stale lease rejected'];
 if(process.argv.includes('--android')){
  await browser.close();browser=null;await focus('HkAagent Owned Editor');await fs.writeFile(output+'.reset','');
  await until(async()=>JSON.parse(await fs.readFile(output,'utf8')).text==='','Reset owned editor');
  const adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5556';
  const android=args=>run(adb,['-s',device,...args],{timeout:240000,maxBuffer:5*1024*1024});
  const variant=process.env.TARS_TEST_OPTIMIZED_NATIVE==='true'?'benchmark':'debug';
  for(const apk of [`android/client/build/outputs/apk/${variant}/client-${variant}.apk`,`android/client/build/outputs/apk/androidTest/${variant}/client-${variant}-androidTest.apk`])await android(['install','-r',apk]);
  await android(['reverse','tcp:3107','tcp:'+app.server.address().port]);
  const credentials=path.join(state,'android-credentials.json');await fs.writeFile(credentials,JSON.stringify({endpoint:'http://127.0.0.1:3107/',token:config.token}),{mode:0o600});
  const directory='/sdcard/Android/data/com.tars.agentremote/files';await android(['shell','mkdir','-p',directory]);await android(['push',credentials,directory+'/current-focus-credentials.json']);await fs.unlink(credentials);
  const result=await android(['shell','am','instrument','-w','-e','class','com.tars.agent.mobile.RemoteCurrentFocusTest,com.tars.agent.mobile.RemoteKeyboardTest','-e','ownedDesktopFixture',':95','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
  await fs.writeFile(path.join(state,'android.log'),result.stdout+result.stderr);assert.ok(result.stdout.includes('OK (4 tests)'),result.stdout);
  await until(async()=>JSON.parse(await fs.readFile(output,'utf8')).text==='Android 当前焦点 123\nSecond line','Phone text must reach the actual editor');
  assert.equal(JSON.parse(await fs.readFile(output,'utf8')).clipboard,'OWNED_CLIPBOARD_UNCHANGED');
  await android(['pull',directory+'/current-focus-phone.png',path.join(state,'android.png')]);await android(['reverse','--remove','tcp:3107']);cases.push('actual phone touch selects editor','phone text button Unicode/newline','phone Win+L keyboard sequence');
 }
 const result={display,cases,passed:true};
 await fs.writeFile(path.join(state,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({...result,evidence:state}));
}finally{await browser?.close();await app?.close();for(const child of children)child.kill();}
