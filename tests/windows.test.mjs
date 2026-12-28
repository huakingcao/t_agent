import test from 'node:test';
import assert from 'node:assert/strict';
import {WindowsDesktopTools,validateWindowsInput} from '../src/windows-desktop.mjs';
import {withinProject} from '../src/codex-app.mjs';
import path from 'node:path';
import {spawn} from 'node:child_process';
test('Windows project matching accepts child folders and rejects adjacent paths and other drives',()=>{
 assert.equal(withinProject('C:\\work\\repo','C:\\work',path.win32),true);
 assert.equal(withinProject('C:/Work/repo','c:\\work',path.win32),true);
 assert.equal(withinProject('C:\\workspace','C:\\work',path.win32),false);
 assert.equal(withinProject('D:\\work','C:\\work',path.win32),false);
});
test('Windows rejects out-of-bounds input, arbitrary keys and foreign window IDs',()=>{
 const size={width:1920,height:1080};
 assert.throws(()=>validateWindowsInput('click',{x:1920,y:1},size),/坐标/);
 assert.throws(()=>validateWindowsInput('drag',{x:1,y:1,toX:-1,toY:3},size),/坐标/);
 assert.throws(()=>validateWindowsInput('key',{key:'ctrl+c;Start-Process bad'},size),/按键/);
 assert.throws(()=>validateWindowsInput('focus',{window:'not-a-handle'},size),/窗口/);
 assert.throws(()=>validateWindowsInput('scroll',{direction:'down',amount:21},size),/滚动/);
 validateWindowsInput('key',{key:'ctrl+c'},size);validateWindowsInput('key',{key:'super_L'},size);
});
test('desktop input detects virtual-screen origin changes before sending',async()=>{
 const desktop=new WindowsDesktopTools({});desktop.geometry=async()=>({width:100,height:100,originX:-100,originY:0});
 desktop.frames.set('valid',{createdAt:Date.now(),width:100,height:100,originX:0,originY:0});
 await assert.rejects(desktop.input('valid','click',{x:1,y:1}),/变化/);
});
test('locked Windows geometry does not make the user capture available',async()=>{
 const desktop=new WindowsDesktopTools({});
 desktop.geometry=async()=>({width:800,height:600});
 desktop.worker=async action=>{assert.equal(action,'desktopStatus');return {available:false,width:800,height:600};};
 assert.equal((await desktop.status()).available,false);
 desktop.worker=async()=>({available:true,width:800,height:600});
 assert.equal((await desktop.status()).available,true);
});
test('Windows worker captures interactive desktop without changing input', {skip:process.platform!=='win32'},async()=>{
 const desktop=new WindowsDesktopTools({});const geometry=await desktop.geometry();assert.ok(geometry.width>0&&geometry.height>0);
 const shot=await desktop.execute('screenshot');assert.equal(shot.mime,'image/png');assert.equal(shot.image.subarray(1,4).toString(),'PNG');
 const windows=await desktop.execute('windows');assert.ok(Array.isArray(windows));
 const displays=await desktop.displayModes();assert.ok(Array.isArray(displays.outputs));assert.ok(displays.outputs.some(o=>o.current&&o.modes.some(m=>m.id===o.current)));await assert.rejects(desktop.setDisplayMode('primary','99999x99999@60'),/不可用/);
});
test('Windows input sends Unicode and Return to an isolated test window', {skip:process.platform!=='win32'},async()=>{
 const script=`import ctypes,tkinter as tk,json
ctypes.windll.user32.SetProcessDPIAware()
r=tk.Tk();r.title('Tars isolated input test');r.geometry('460x180+100+100')
e=tk.Entry(r);e.place(x=20,y=20,width=350,height=40)
r.update();print(json.dumps({'x':e.winfo_rootx()+30,'y':e.winfo_rooty()+20}),flush=True)
e.bind('<Return>',lambda event: print(json.dumps({'text':e.get()}),flush=True))
r.mainloop()`;
 const child=spawn('python',['-c',script],{stdio:['ignore','pipe','pipe'],windowsHide:true});
 let buffer='',errors='',values=[],waiting;
 child.stdout.on('data',chunk=>{buffer+=chunk;let lines=buffer.split('\n');buffer=lines.pop();for(const line of lines){try{const value=JSON.parse(line);if(waiting){const resolve=waiting;waiting=null;resolve(value);}else values.push(value);}catch{}}});
 child.stderr.on('data',d=>errors+=d);child.on('error',e=>errors+=e.message);
 const next=()=>new Promise((resolve,reject)=>{if(values.length)return resolve(values.shift());const timer=setTimeout(()=>{waiting=null;reject(new Error('Windows input verification timeout: '+errors));},20000);waiting=value=>{clearTimeout(timer);resolve(value);};});
 try{const point=await next(),desktop=new WindowsDesktopTools({}),size=await desktop.geometry();await desktop.execute('click',{x:point.x-(size.originX||0),y:point.y-(size.originY||0)});await desktop.execute('type',{text:'Windows 中文输入验证'});await desktop.execute('key',{key:'Return'});assert.equal((await next()).text,'Windows 中文输入验证');}finally{child.kill();}
});
