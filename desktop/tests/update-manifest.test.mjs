import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {verifyUpdateManifest} from '../src/update-manifest.mjs';

const publisher=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const now=1800000000000;
const release={schema:1,platform:'linux',architecture:'x64',channel:'stable',sequence:7,version:'0.4.1',sourceCommit:'a'.repeat(40),issuedAt:now-1000,expiresAt:now+86400000,
 artifact:{url:'https://github.com/huakingcao/t_agent/releases/download/v0.4.1/linux.tar.gz',bytes:12345,sha256:'b'.repeat(64)}};
const options={trustedKeys:{publisher:publisher.publicKey.export({type:'spki',format:'pem'})},platform:'linux',architecture:'x64',currentSequence:6,now};
function envelope(value=release,key=publisher.privateKey){
 const payload=Buffer.from(JSON.stringify(value));
 return JSON.stringify({schema:1,keyId:'publisher',payload:payload.toString('base64'),signature:sign(null,payload,key).toString('base64')});
}
test('signed release binds publisher, platform, artifact and increasing version sequence',()=>{
 const result=verifyUpdateManifest(envelope(),options);
 assert.equal(result.sourceCommit,release.sourceCommit);assert.deepEqual(result.artifact,release.artifact);
 assert.ok(Object.isFrozen(result));assert.ok(Object.isFrozen(result.artifact));
 const windows={...release,platform:'win32'};
 assert.equal(verifyUpdateManifest(envelope(windows),{...options,platform:'win32'}).platform,'win32');
});
test('tampering, a different signer, noncanonical envelope and untrusted key cannot authorize a release',()=>{
 const altered=JSON.parse(envelope());altered.payload=Buffer.from(JSON.stringify({...release,sequence:8})).toString('base64');
 assert.throws(()=>verifyUpdateManifest(JSON.stringify(altered),options),/signature/);
 assert.throws(()=>verifyUpdateManifest(envelope(release,other.privateKey),options),/signature/);
 assert.throws(()=>verifyUpdateManifest(envelope(),{...options,trustedKeys:{}}),/not trusted/);
 const malformed=JSON.parse(envelope());malformed.signature+='=';
 assert.throws(()=>verifyUpdateManifest(JSON.stringify(malformed),options),/encoding/);
 assert.throws(()=>verifyUpdateManifest(' '.repeat(16385),options),/limit/);
});
test('valid signatures do not bypass expiry, rollback, wrong target or artifact bounds',()=>{
 for(const patch of [
  {sequence:6},{sequence:5},{platform:'win32'},{architecture:'arm64'},{channel:'preview'},
  {expiresAt:now},{issuedAt:now+300001},{expiresAt:now+31*86400000},{version:'bad'},{sourceCommit:'bad'},
  {artifact:{...release.artifact,bytes:1024*1024*1024+1}},
  {artifact:{...release.artifact,sha256:'bad'}},
  ...['http://github.com/huakingcao/t_agent/releases/download/v/a.zip','https://example.com/v/a.zip',
   'https://github.com/other/repo/releases/download/v/a.zip','https://user@github.com/huakingcao/t_agent/releases/download/v/a.zip',
   'https://github.com/huakingcao/t_agent/releases/download/v/a.zip?token=value',
   'https://github.com/huakingcao/t_agent/releases/download/v/a%2Fother.zip'].map(url=>({artifact:{...release.artifact,url}})),
 ])assert.throws(()=>verifyUpdateManifest(envelope({...release,...patch}),options),JSON.stringify(patch));
});
