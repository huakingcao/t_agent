import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeDurable} from '../src/durable-state.mjs';

test('restrictive service umask preserves readable public registration and private state', {skip:process.platform==='win32'},async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-durable-permissions-'));
 const moduleUrl=new URL('../src/durable-state.mjs',import.meta.url).href;
 try{
  const source=`import {writeDurable} from ${JSON.stringify(moduleUrl)};
   process.umask(0o077);
   await writeDurable(process.argv[1]+'/registration.json','public',{mode:0o644});
   await writeDurable(process.argv[1]+'/identity','private');`;
  await promisify(execFile)(process.execPath,['--input-type=module','-e',source,directory]);
  assert.equal((await fs.stat(path.join(directory,'registration.json'))).mode&0o777,0o644);
  assert.equal((await fs.stat(path.join(directory,'identity'))).mode&0o777,0o600);
 }finally{await fs.rm(directory,{recursive:true,force:true})}
});

test('exclusive task reservations publish one complete winner without replacing it',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-durable-exclusive-'));
 const file=path.join(directory,'request.json');
 try{
  const attempts=await Promise.allSettled(Array.from({length:16},(_,id)=>writeDurable(file,JSON.stringify({id,prompt:'中'.repeat(8192)}),{exclusive:true})));
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  for(const failure of attempts.filter(x=>x.status==='rejected'))assert.equal(failure.reason.code,'EEXIST');
  const saved=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(saved.prompt,'中'.repeat(8192));
  assert.equal(attempts[saved.id].status,'fulfilled');
  assert.deepEqual(await fs.readdir(directory),['request.json']);
  if(process.platform!=='win32')assert.equal((await fs.stat(file)).mode&0o077,0);
 }finally{await fs.rm(directory,{recursive:true,force:true})}
});

test('failed content flush preserves the previous configuration and removes unpublished data',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-durable-flush-'));
 const file=path.join(directory,'config.json');
 const originalOpen=fs.open;
 try{
  await writeDurable(file,'{"original":true}');
  fs.open=async(...args)=>{
   const handle=await originalOpen(...args);
   if(String(args[0]).startsWith(path.join(directory,'.config.json-')))
    handle.sync=async()=>{throw Object.assign(new Error('Owned injected storage flush failure'),{code:'EIO'})};
   return handle;
  };
  await assert.rejects(writeDurable(file,'{"replacement":true}'),{code:'EIO'});
  assert.equal(await fs.readFile(file,'utf8'),'{"original":true}');
  assert.deepEqual(await fs.readdir(directory),['config.json']);
 }finally{fs.open=originalOpen;await fs.rm(directory,{recursive:true,force:true})}
});

test('actual writer process death leaves the last published JSON readable',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-durable-death-'));
 const file=path.join(directory,'config.json');
 const moduleUrl=new URL('../src/durable-state.mjs',import.meta.url).href;
 let child;
 try{
  await writeDurable(file,JSON.stringify({generation:0,payload:'original'}));
  const source=`import {writeDurable} from ${JSON.stringify(moduleUrl)};
   for(let generation=1;;generation++){
    await writeDurable(process.env.TARS_OWNED_DURABLE_FILE,JSON.stringify({generation,payload:'x'.repeat(262144)}));
    if(generation===1)process.stdout.write('committed\\n');
   }`;
  child=spawn(process.execPath,['--input-type=module','-e',source],{env:{...process.env,TARS_OWNED_DURABLE_FILE:file},stdio:['ignore','pipe','pipe']});
  const exited=once(child,'exit');
  await Promise.race([once(child.stdout,'data'),exited.then(()=>{throw new Error('Owned writer exited before committing')}),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('Owned writer readiness timeout')),10000);timer.unref()})]);
  child.kill('SIGKILL');await exited;
  const saved=JSON.parse(await fs.readFile(file,'utf8'));
  assert.ok(saved.generation>=1);
  assert.equal(saved.payload.length,262144);
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');await fs.rm(directory,{recursive:true,force:true})}
});
