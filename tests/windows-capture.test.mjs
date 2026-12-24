import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Writable} from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {WindowsCapture} from '../src/windows-capture.mjs';

async function fixture(t,{helperCode=0,busy=false,crash=false}={}){
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'tars-capture-test-'));t.after(()=>fs.rm(state,{recursive:true,force:true}));
 const calls=[];let exited=0,probe=0;
 const capture=new WindowsCapture({directory:state,state,port:5917,onExit:()=>exited++,portListening:async()=>busy||++probe>1,
  spawnProcess:(executable,args,options)=>{
   const child=new EventEmitter();child.kill=()=>queueMicrotask(()=>child.emit('exit',0));
   const entry={executable,args,options,child};calls.push(entry);
   if(executable.endsWith('setpasswd.exe'))child.stdin=new Writable({write(bytes,encoding,next){entry.secret=bytes.toString();next();queueMicrotask(()=>child.emit('exit',helperCode))}});
   else if(crash)queueMicrotask(()=>child.emit('exit',1));
   return child;
  }});
 t.after(()=>capture.stop());return {capture,calls,state,exitCount:()=>exited};
}
test('owned capture binds loopback, uses private stdin auth and never reuses shared config',async t=>{
 const {capture,calls,state,exitCount}=await fixture(t);const password=await capture.start();assert.equal(password.length,8);assert.equal(calls.length,2);
 assert.equal(calls[0].secret,password+'\n');assert.deepEqual(calls[0].args,['--stdin']);
 assert.equal(calls[0].options.env.TARS_CAPTURE_INI,path.join(state,'windows-capture/private.ini'));
 assert.ok(!JSON.stringify(calls.map(call=>call.args)).includes(password));
 const ini=await fs.readFile(path.join(state,'windows-capture/private.ini'),'utf8');
 for(const text of ['LoopbackOnly=1','AuthRequired=1','HTTPConnect=0','PortNumber=5917','AllowProperties=0'])assert.ok(ini.includes(text));
 assert.equal(calls[1].options.cwd,path.join(state,'windows-capture'));assert.deepEqual(calls[1].args.slice(-2),['-multi','-run']);
 await capture.stop();assert.equal(capture.child,null);assert.equal(exitCount(),0);
});
test('port collision fails before creating configuration or starting a process',async t=>{
 const {capture,calls,state}=await fixture(t,{busy:true});await assert.rejects(capture.start(),/占用/);assert.equal(calls.length,0);await assert.rejects(fs.stat(path.join(state,'windows-capture')),/ENOENT/);
});
test('failed credential helper never starts unauthenticated desktop',async t=>{
 const {capture,calls}=await fixture(t,{helperCode:3});await assert.rejects(capture.start(),/认证准备失败/);assert.equal(calls.length,1);assert.equal(capture.child,null);
});
test('capture death invalidates the remote lease',async t=>{
 const {capture,calls,exitCount}=await fixture(t);await capture.start();calls[1].child.emit('exit',1);assert.equal(exitCount(),1);assert.equal(capture.child,null);
});
