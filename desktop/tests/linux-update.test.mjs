import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {validateProfile,writeJournal,snapshotArchive} from '../install/linux-update.mjs';

const profile={schema:1,transaction:'a'.repeat(32),phase:'prepared',identityHash:'b'.repeat(64),
 installation:'/opt/tars-agent/Tars Agent',owner:1000,ownerHome:'/home/user',display:':98',
 xauthority:'/home/user/.Xauthority',state:'/home/user/.local/share/tars-agent'};
test('Linux archive snapshot rejects oversized or special inputs before writing',{skip:process.platform!=='linux'},async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-update-snapshot-'));
 try{
  const source=path.join(directory,'archive'),destination=path.join(directory,'snapshot');
  await fs.writeFile(source,'complete');
  await assert.rejects(snapshotArchive(source,destination,3),/bounded regular file/);
  await assert.rejects(fs.stat(destination),{code:'ENOENT'});
  await assert.rejects(snapshotArchive(directory,destination),/bounded regular file/);
  const link=path.join(directory,'archive-link');await fs.symlink(source,link);
  await assert.rejects(snapshotArchive(link,destination),{code:'ELOOP'});
  await snapshotArchive(source,destination,8);
  assert.equal(await fs.readFile(destination,'utf8'),'complete');
  await assert.rejects(snapshotArchive(source,destination,8),{code:'EEXIST'});
  assert.equal(await fs.readFile(destination,'utf8'),'complete');
 }finally{await fs.rm(directory,{recursive:true,force:true})}
});
test('Linux recovery journal constrains installation and interactive owner paths',()=>{
 assert.deepEqual(validateProfile({...profile}),profile);
 for(const mutation of [
  {installation:'/opt/tars-agent/../escape'},{installation:'/opt/tars-agent/.tars-agent-update-recovery'},
  {installation:'/tmp/user-install'},{state:'/home/other/state'},{state:'/home/user/../other'},
  {xauthority:'/run/user/1001/Xauthority'},{owner:0},{ownerHome:'/'},{display:':0\ncommand'},
  {transaction:'../escape'},{phase:'unknown'},{identityHash:'bad'},
 ])assert.throws(()=>validateProfile({...profile,...mutation}));
 assert.equal(validateProfile({...profile,xauthority:'/run/user/1000/Xauthority'}).owner,1000);
});
test('Linux recovery publication atomically replaces complete journal and clears temporary files', {skip:process.platform!=='linux'}, async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-linux-update-'));
 try{
  const file=path.join(directory,'journal.json');await writeJournal(file,JSON.stringify(profile));
  assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),profile);
  await writeJournal(file,JSON.stringify({...profile,phase:'committed'}));
  assert.equal(JSON.parse(await fs.readFile(file,'utf8')).phase,'committed');
  assert.deepEqual(await fs.readdir(directory),['journal.json']);
  assert.equal((await fs.stat(file)).mode&0o777,0o600);
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('standalone boot recovery imports without depending on the replaced installation',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-recovery-import-'));
 try{
  const file=path.join(directory,'linux-update.mjs');
  await fs.copyFile(new URL('../install/linux-update.mjs',import.meta.url),file);
  await promisify(execFile)(process.execPath,['--input-type=module','-e','await import('+JSON.stringify(pathToFileURL(file).href)+')']);
 }finally{await fs.rm(directory,{recursive:true,force:true})}
});
