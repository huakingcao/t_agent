import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {prepareUpdateDownload} from '../src/update-download.mjs';
const key=generateKeyPairSync('ed25519'),bytes=Buffer.from('actual signed archive fixture');
const now=1800000000000;
const identity={trustedKeys:{publisher:key.publicKey.export({type:'spki',format:'pem'})},platform:'linux',architecture:'x64',currentSequence:1,now};
const release={schema:1,platform:'linux',architecture:'x64',channel:'stable',sequence:2,version:'0.4.1',sourceCommit:'a'.repeat(40),issuedAt:now-1000,expiresAt:now+60000,
 artifact:{url:'https://github.com/huakingcao/t_agent/releases/download/v0.4.1/linux.tar.gz',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}};
function envelope(){const payload=Buffer.from(JSON.stringify(release));return JSON.stringify({schema:1,keyId:'publisher',payload:payload.toString('base64'),signature:sign(null,payload,key.privateKey).toString('base64')});}
async function fixture(t){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-update-download-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));return directory;}
test('authenticated artifact follows bounded GitHub asset redirect and persists exact bytes',async t=>{
 const directory=await fixture(t),progress=[];let calls=0;
 const result=await prepareUpdateDownload(envelope(),identity,{directory,onProgress:value=>progress.push(value),fetcher:async(url,options)=>{
  assert.equal(options.redirect,'manual');assert.equal(options.headers['Accept-Encoding'],'identity');
  return ++calls===1?new Response(null,{status:302,headers:{location:'https://release-assets.githubusercontent.com/asset?signature=temporary'}}):new Response(bytes,{headers:{'content-length':String(bytes.length)}});
 }});
 assert.equal(calls,2);assert.deepEqual(await fs.readFile(result.archive),bytes);if(process.platform!=='win32')assert.equal((await fs.stat(result.archive)).mode&0o777,0o600);
 assert.equal(progress.at(-1).bytes,bytes.length);assert.equal(result.release.sequence,2);
});
test('untrusted manifest performs no network request and creates no snapshot',async t=>{
 const directory=await fixture(t);let contacted=false;
 await assert.rejects(prepareUpdateDownload(envelope(),{...identity,trustedKeys:{}},{directory,fetcher:async()=>{contacted=true}}),/not trusted/);
 assert.equal(contacted,false);assert.deepEqual(await fs.readdir(directory),[]);
});
test('foreign redirects, loops, error statuses and unexpected encodings are rejected',async t=>{
 const directory=await fixture(t);
 for(const location of ['http://github.com/huakingcao/t_agent/releases/download/v/a','https://example.com/a','https://user@release-assets.githubusercontent.com/a','https://github.com/other/repo/releases/download/v/a']){
  await assert.rejects(prepareUpdateDownload(envelope(),identity,{directory,fetcher:async()=>new Response(null,{status:302,headers:{location}})}),/redirect/i);
 }
 await assert.rejects(prepareUpdateDownload(envelope(),identity,{directory,fetcher:async()=>new Response(null,{status:302,headers:{location:release.artifact.url}})}),/limit/);
 for(const response of [new Response('error',{status:503}),new Response(bytes,{headers:{'content-length':'1'}}),new Response(bytes,{headers:{'content-encoding':'gzip'}})]){
  await assert.rejects(prepareUpdateDownload(envelope(),identity,{directory,fetcher:async()=>response}));
 }
 assert.deepEqual(await fs.readdir(directory),[]);
});
test('corruption, truncation, oversized stream and transport failure remove partial snapshots',async t=>{
 const directory=await fixture(t);
 const failed=new ReadableStream({start(controller){controller.enqueue(bytes.subarray(0,5));controller.error(new Error('connection lost'));}});
 for(const body of [Buffer.alloc(bytes.length,1),bytes.subarray(0,5),Buffer.concat([bytes,bytes]),failed]){
  await assert.rejects(prepareUpdateDownload(envelope(),identity,{directory,fetcher:async()=>new Response(body)}));
  assert.deepEqual(await fs.readdir(directory),[]);
 }
});
test('cancellation before and during preparation cleans only its own temporary file',async t=>{
 const directory=await fixture(t),sentinel=path.join(directory,'existing');await fs.writeFile(sentinel,'preserve');
 const aborted=new AbortController();aborted.abort();
 await assert.rejects(prepareUpdateDownload(envelope(),identity,{directory,signal:aborted.signal,fetcher:async()=>{throw new Error('must not contact')}}));
 const controller=new AbortController();
 await assert.rejects(prepareUpdateDownload(envelope(),identity,{directory,signal:controller.signal,onProgress:()=>controller.abort(),fetcher:async()=>new Response(bytes)}));
 assert.deepEqual(await fs.readdir(directory),['existing']);assert.equal(await fs.readFile(sentinel,'utf8'),'preserve');
});

test('a stalled request has a bounded timeout and never creates a snapshot',async t=>{
 const directory=await fixture(t);
 // Keep the event loop alive as a real HTTP socket would; production timers are unref'ed.
 const keepAlive=setInterval(()=>{},1000);
 try{
  await assert.rejects(prepareUpdateDownload(envelope(),identity,{directory,timeoutMs:10,fetcher:async(_url,{signal})=>new Promise((resolve,reject)=>{
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  })}),/timed out/);
  assert.deepEqual(await fs.readdir(directory),[]);
 }finally{clearInterval(keepAlive)}
});
