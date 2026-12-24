import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {createSignedUpdateManifest} from '../src/update-publisher.mjs';
import {verifyUpdateManifest} from '../src/update-manifest.mjs';
const keys=generateKeyPairSync('ed25519'),privateKey=keys.privateKey.export({type:'pkcs8',format:'pem'}),now=1800000000000;
const release={schema:1,platform:'linux',architecture:'x64',channel:'stable',sequence:2,version:'0.4.1',sourceCommit:'a'.repeat(40),issuedAt:now-1000,expiresAt:now+60000,
 artifact:{url:'https://github.com/huakingcao/t_agent/releases/download/v0.4.1/linux.tar.gz',bytes:1,sha256:'incorrect caller digest'}};
async function fixture(t){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-publish-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));return directory;}
test('publisher hashes the actual archive rather than accepting caller digest or byte count',async t=>{
 const directory=await fixture(t),artifact=path.join(directory,'archive');await fs.writeFile(artifact,'actual archive');
 const result=await createSignedUpdateManifest({release,artifact,privateKey,keyId:'publisher',now});
 assert.equal(result.release.artifact.bytes,14);assert.equal(result.release.artifact.sha256,createHash('sha256').update('actual archive').digest('hex'));
 assert.ok(!result.envelope.includes('PRIVATE KEY'));
 assert.deepEqual(verifyUpdateManifest(result.envelope,{trustedKeys:{publisher:keys.publicKey.export({type:'spki',format:'pem'})},platform:'linux',architecture:'x64',currentSequence:1,now}),result.release);
});
test('publisher refuses invalid release identity, empty archive and non-file input',async t=>{
 const directory=await fixture(t),artifact=path.join(directory,'archive');await fs.writeFile(artifact,'archive');
 for(const patch of [{sequence:0},{platform:'darwin'},{expiresAt:now},{sourceCommit:'unknown'},{artifact:{url:'https://example.com/archive'}}]){
  await assert.rejects(createSignedUpdateManifest({release:{...release,...patch},artifact,privateKey,keyId:'publisher',now}));
 }
 await fs.writeFile(artifact,'');await assert.rejects(createSignedUpdateManifest({release,artifact,privateKey,keyId:'publisher',now}),/regular file/);
 await assert.rejects(createSignedUpdateManifest({release,artifact:directory,privateKey,keyId:'publisher',now}));
});
