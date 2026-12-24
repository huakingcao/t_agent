import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import afterPack from '../build/after-pack.cjs';

test('Linux package removes writable resource permissions without following links', {skip:process.platform==='win32'}, async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'tars-package-permissions-'));
  try {
    const output=path.join(root,'linux-unpacked');
    const resources=path.join(output,'resources');
    const executable=path.join(output,'agent');
    const external=path.join(root,'external');
    await fs.mkdir(resources,{recursive:true});
    await fs.chmod(output,0o775);
    await fs.chmod(resources,0o777);
    await fs.writeFile(executable,'fixture');
    await fs.chmod(executable,0o775);
    await fs.writeFile(external,'outside package');
    await fs.chmod(external,0o666);
    await fs.symlink(external,path.join(resources,'external-link'));
    await afterPack({electronPlatformName:'linux',appOutDir:output});
    assert.equal((await fs.stat(output)).mode&0o777,0o755);
    assert.equal((await fs.stat(resources)).mode&0o777,0o755);
    assert.equal((await fs.stat(executable)).mode&0o777,0o755);
    assert.equal((await fs.stat(external)).mode&0o777,0o666);
    assert.equal(await fs.readlink(path.join(resources,'external-link')),external);
  } finally {await fs.rm(root,{recursive:true,force:true});}
});
