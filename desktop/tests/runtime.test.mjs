import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {installedRuntime} from '../src/runtime.mjs';
test('installed runtime verifies identity and critical components before execution; rejects corruption and escape',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-runtime-test-'));
 const paths={server:'adapter/src/server.mjs',configuration:'adapter/src/config.mjs',media:'adapter/media/host.py',python:'python/bin/python3',network:'network/tars-agent-network',browser:'browser/chrome'};
 const manifest={schema:1,stage:'acceptance-pending',platform:'linux',architecture:'x64',components:{}};
 try{
  for(const [name,file] of Object.entries(paths)){const target=path.join(directory,file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,'owned '+name);manifest.components[name]={path:file,sha256:createHash('sha256').update('owned '+name).digest('hex')}}
  const save=()=>fs.writeFile(path.join(directory,'manifest.json'),JSON.stringify(manifest));await save();
  const result=await installedRuntime(directory,{platform:'linux',architecture:'x64'});assert.equal(result.root,path.join(directory,'adapter'));
  await assert.rejects(installedRuntime(directory,{platform:'win32',architecture:'x64'}),/identity/);
  await fs.writeFile(path.join(directory,paths.python),'modified runtime');await assert.rejects(installedRuntime(directory,{platform:'linux',architecture:'x64'}),/checksum/);
  manifest.components.python.path='../external';await save();await assert.rejects(installedRuntime(directory,{platform:'linux',architecture:'x64'}),/Invalid/);
 }finally{await fs.rm(directory,{recursive:true,force:true})}
});
