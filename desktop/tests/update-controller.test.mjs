import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {UpdateController} from '../src/update-controller.mjs';
const keys=generateKeyPairSync('ed25519'),now=1800000000000,data=Buffer.from('archive');
const release={schema:1,platform:'linux',architecture:'x64',channel:'stable',sequence:2,version:'0.4.1',sourceCommit:'a'.repeat(40),issuedAt:now-1000,expiresAt:now+60000,
 artifact:{url:'https://github.com/huakingcao/t_agent/releases/download/v0.4.1/linux.tar.gz',bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}};
const payload=Buffer.from(JSON.stringify(release)),envelope=JSON.stringify({schema:1,keyId:'publisher',payload:payload.toString('base64'),signature:sign(null,payload,keys.privateKey).toString('base64')});
async function fixture(t,fetcher){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-update-ui-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));return new UpdateController({directory,identity:{platform:'linux',architecture:'x64',currentSequence:1,now,trustedKeys:{publisher:keys.publicKey.export({type:'spki',format:'pem'})}},fetcher});}
test('preparation owns verified files; failed elevation can retry but service handoff is single-flight',async t=>{
 const manager=await fixture(t,async()=>new Response(data));
 await assert.rejects(manager.install(()=>{}),/No verified/);
 await manager.prepare(envelope);assert.equal(manager.status().phase,'prepared');
 await assert.rejects(manager.install(async()=>{throw new Error('elevation denied')}),/denied/);assert.equal(manager.status().phase,'prepared');
 let finish,started;const ready=new Promise(resolve=>{started=resolve});const launched=manager.install(async prepared=>{assert.deepEqual(await fs.readFile(prepared.archive),data);assert.equal(await fs.readFile(prepared.manifest,'utf8'),envelope);await new Promise(resolve=>{finish=resolve;started()})});
 await ready;
 await assert.rejects(manager.prepare(envelope),/already/);assert.throws(()=>manager.cancel(),/服务切换/);
 finish();await launched;assert.equal(manager.status().phase,'installing');
 const exposed=manager.status();exposed.phase='idle';assert.equal(manager.status().phase,'installing');
});
test('in-flight preparation rejects duplicate clicks and cancellation clears only its own operation',async t=>{
 let started;const ready=new Promise(resolve=>{started=resolve});
 const manager=await fixture(t,async(_url,{signal})=>{started();return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))});
 const pending=manager.prepare(envelope);await ready;await assert.rejects(manager.prepare(envelope),/already/);
 manager.cancel();await assert.rejects(pending);assert.equal(manager.status().phase,'cancelled');assert.deepEqual(await fs.readdir(manager.directory),[]);
 manager.fetcher=async()=>new Response(data);await manager.prepare(envelope);assert.equal(manager.status().phase,'prepared');
});

test('an invalid replacement manifest preserves an already prepared working update',async t=>{
 const manager=await fixture(t,async()=>new Response(data));await manager.prepare(envelope);
 const original=manager.prepared;
 await assert.rejects(manager.prepare('{}'));
 assert.equal(manager.status().phase,'prepared');assert.equal(manager.prepared,original);
 assert.deepEqual(await fs.readFile(original.archive),data);assert.equal(await fs.readFile(original.manifest,'utf8'),envelope);
});

test('restart restores only an intact signed preparation; corrupt bytes never become installable',async t=>{
 const manager=await fixture(t,async()=>new Response(data));await manager.prepare(envelope);
 const restored=new UpdateController({directory:manager.directory,identity:manager.identity});
 assert.equal((await restored.restore()).phase,'prepared');assert.deepEqual(restored.prepared,manager.prepared);
 await fs.writeFile(restored.prepared.archive,'corrupt');
 const corrupt=new UpdateController({directory:manager.directory,identity:manager.identity});
 assert.equal((await corrupt.restore()).phase,'failed');await assert.rejects(corrupt.install(()=>{}),/No verified/);
});
test('foreign cache paths and already installed signed releases cannot restore executable preparation',async t=>{
 const manager=await fixture(t,async()=>new Response(data));await manager.prepare(envelope);
 const installed=new UpdateController({directory:manager.directory,identity:{...manager.identity,currentSequence:2}});
 assert.equal((await installed.restore()).phase,'idle');assert.equal(installed.prepared,null);
 assert.deepEqual(await fs.readdir(manager.directory),[]);
 await fs.writeFile(path.join(manager.directory,'prepared.json'),JSON.stringify({schema:1,archive:'../foreign'}));
 const foreign=new UpdateController({directory:manager.directory,identity:manager.identity});
 assert.equal((await foreign.restore()).phase,'failed');assert.equal(foreign.prepared,null);
});

test('a missing referenced archive is a recoverable failure rather than a silent idle state',async t=>{
 const manager=await fixture(t,async()=>new Response(data));await manager.prepare(envelope);await fs.rm(manager.prepared.archive);
 const restored=new UpdateController({directory:manager.directory,identity:manager.identity,fetcher:manager.fetcher});assert.equal((await restored.restore()).phase,'failed');
 await restored.prepare(envelope);assert.equal(restored.status().phase,'prepared');
});

test('restored system handoff remains single-flight; failed outcome allows new preparation',async t=>{
 const manager=await fixture(t,async()=>new Response(data));await manager.prepare(envelope);
 manager.resumeInstall();await assert.rejects(manager.install(()=>{}),/No verified/);await assert.rejects(manager.prepare(envelope),/already/);
 manager.observeInstallation({phase:'failed',message:'System rejected this archive'});
 assert.equal(manager.status().phase,'failed');await manager.prepare(envelope);assert.equal(manager.status().phase,'prepared');
 await manager.install(async()=>{});manager.observeInstallation({phase:'completed'});assert.equal(manager.status().phase,'completed');
 await assert.rejects(manager.install(()=>{}),/No verified/);
 assert.throws(()=>manager.observeInstallation({phase:'arbitrary'}),/Invalid installation/);
});
