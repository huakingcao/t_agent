import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {authorizeUpdate} from '../src/update-authorization.mjs';
const keys=generateKeyPairSync('ed25519'),now=1800000000000;
const policy={schema:1,channel:'stable',installedSequence:1,trustedKeys:{publisher:keys.publicKey.export({type:'spki',format:'pem'})}};
const release={schema:1,platform:'linux',architecture:'x64',channel:'stable',sequence:2,version:'0.4.1',sourceCommit:'a'.repeat(40),issuedAt:now-1000,expiresAt:now+60000,
 artifact:{url:'https://github.com/huakingcao/t_agent/releases/download/v0.4.1/linux.tar.gz',bytes:5,sha256:'b'.repeat(64)}};
function envelope(patch={}){const payload=Buffer.from(JSON.stringify({...release,...patch}));return JSON.stringify({schema:1,keyId:'publisher',payload:payload.toString('base64'),signature:sign(null,payload,keys.privateKey).toString('base64')});}
const options={policy,platform:'linux',now};
test('protected high-water sequence permits only the exact interrupted authorization to retry',()=>{
 const signed=envelope(),first=authorizeUpdate(signed,options);
 assert.equal(first.authorization.sequence,2);
 assert.deepEqual(authorizeUpdate(signed,{...options,previous:first.authorization}),first);
 assert.throws(()=>authorizeUpdate(envelope({sourceCommit:'c'.repeat(40)}),{...options,previous:first.authorization}),/newer/);
 assert.throws(()=>authorizeUpdate(envelope({sequence:1}),{...options,previous:first.authorization}),/newer/);
 assert.equal(authorizeUpdate(envelope({sequence:3}),{...options,previous:first.authorization}).authorization.sequence,3);
});
test('a completed installation cannot retry a stale update; corrupt or foreign protected state blocks',()=>{
 const signed=envelope(),previous=authorizeUpdate(signed,options).authorization;
 assert.throws(()=>authorizeUpdate(signed,{...options,policy:{...policy,installedSequence:2},previous}),/newer/);
 for(const patch of [{schema:2},{sequence:0},{sequence:NaN},{envelopeSha256:'bad'},{platform:'win32'},{architecture:'arm64'},{channel:'preview'}]){
  assert.throws(()=>authorizeUpdate(signed,{...options,previous:{...previous,...patch}}),/Protected/);
 }
 for(const value of [null,{...policy,trustedKeys:{}},{...policy,installedSequence:-1}])assert.throws(()=>authorizeUpdate(signed,{...options,policy:value}),/policy/);
});
