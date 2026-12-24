import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {enableUserUnit} from '../src/linux-user-activation.mjs';

test('Linux activation accepts systemctl absolute links and repeated relative registration',{skip:process.platform!=='linux'},async()=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'tars-user-activation-'));
 const name='tars-agent-workstation.service',directory=path.join(base,'graphical-session.target.wants'),file=path.join(directory,name);
 try{
  await fs.writeFile(path.join(base,name),'owned unit');
  await enableUserUnit(base,name);await enableUserUnit(base,name);
  assert.equal(await fs.readlink(file),'../'+name);
  await fs.unlink(file);await fs.symlink(path.join(base,name),file);
  await enableUserUnit(base,name);
  assert.equal(await fs.readlink(file),path.join(base,name));
  await fs.unlink(file);await fs.symlink('/other-owner/'+name,file);
  await assert.rejects(enableUserUnit(base,name),/another service/);
  assert.equal(await fs.readlink(file),'/other-owner/'+name);
  await fs.unlink(file);await fs.rmdir(directory);await fs.mkdir(path.join(base,'other'));
  await fs.symlink(path.join(base,'other'),directory);
  await assert.rejects(enableUserUnit(base,name),/Symlink activation/);
  assert.deepEqual(await fs.readdir(path.join(base,'other')),[]);
 }finally{await fs.rm(base,{recursive:true,force:true})}
});
