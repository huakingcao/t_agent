import test from 'node:test';
import assert from 'node:assert/strict';
import {WindowsDesktopTools,validateWindowsInput} from '../src/windows-desktop.mjs';
import {withinProject} from '../src/codex-app.mjs';
import path from 'node:path';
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
test('Windows worker captures interactive desktop without changing input', {skip:process.platform!=='win32'},async()=>{
 const desktop=new WindowsDesktopTools({});const geometry=await desktop.geometry();assert.ok(geometry.width>0&&geometry.height>0);
 const shot=await desktop.execute('screenshot');assert.equal(shot.mime,'image/png');assert.equal(shot.image.subarray(1,4).toString(),'PNG');
 const windows=await desktop.execute('windows');assert.ok(Array.isArray(windows));
});
