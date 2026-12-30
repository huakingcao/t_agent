import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {MediaHost} from '../src/media-host.mjs';
const valid={type:'offer',sdp:'test-sdp',candidates:[]};
test('workstation output preparation is independent of desktop lease lifetime',async()=>{
 const children=[];
 const media=new MediaHost({mediaPython:process.execPath,root:'/owned'}, {spawnProcess:(executable,args,options)=>{
  const child=new EventEmitter();child.exitCode=null;child.signalCode=null;
  child.kill=()=>{child.signalCode='SIGTERM';child.emit('exit',null,'SIGTERM');return true};
  children.push({child,executable,args,options});return child;
 }});
 if(process.platform!=='linux'){await media.prepareOutput();assert.equal(children.length,0);return;}
 await Promise.all([media.prepareOutput(),media.prepareOutput()]);
 assert.equal(children.length,1);assert.deepEqual(children[0].args,['/owned/media/system_audio.py','--prepare-output']);
 assert.equal(children[0].options.stdio,'ignore');
 media.peers.set('peer','lease');media.request=async()=>({ok:true});
 await media.closePeer('peer','lease');media.revoke('lease');
 assert.equal(children[0].child.signalCode,null);
 children[0].child.emit('error',new Error('owned fixture termination'));
 assert.ok(media.outputRetry);await media.close();assert.equal(media.outputRetry,null);
 await media.prepareOutput();assert.equal(children.length,1);
});
test('quality controls cannot cross computers or create peers',async()=>{
 const media=new MediaHost({});media.peers.set('owned','lease-a');const calls=[];
 media.request=async(route,body)=>{calls.push({route,body});return {quality:body.quality,sequence:body.sequence}};
 await assert.rejects(media.quality('owned','lease-b',1,1),/失效/);
 for(const [mode,seq] of [[true,1],[-1,1],[4,1],[1,0],[1,1.5]])await assert.rejects(media.quality('owned','lease-a',mode,seq),/无效/);
 assert.deepEqual(calls,[]);
 assert.deepEqual(await media.quality('owned','lease-a',3,2),{quality:3,sequence:2});
 assert.deepEqual(calls,[{route:'/quality',body:{peerId:'owned',quality:3,sequence:2,paused:false}}]);
 await assert.rejects(media.quality('owned','lease-a',1,3,'true'),/无效/);
 assert.equal(media.peers.get('owned'),'lease-a');await media.close();
});
test('audio controls require their own peer lease and cannot affect another computer',async()=>{
 const media=new MediaHost({});media.peers.set('owned','lease-a');media.peers.set('foreign','lease-b');
 const calls=[];media.request=async(route,body)=>{calls.push({route,body});return {enabled:body.enabled,sequence:body.sequence}};
 await assert.rejects(media.audio('foreign','lease-a',false,1),/失效/);
 await assert.rejects(media.audio('owned','lease-a','false',1),/无效/);
 await assert.rejects(media.audio('owned','lease-a',false,-1),/无效/);
 assert.equal(calls.length,0);
 assert.deepEqual(await media.audio('owned','lease-a',false,2),{enabled:false,sequence:2});
 assert.deepEqual(calls,[{route:'/audio',body:{peerId:'owned',enabled:false,sequence:2}}]);
 await media.close();
});
test('media statistics are restricted to the current lease and omit internal peer identities',async()=>{
 const media=new MediaHost({});media.peers.set('owned','lease-a');media.peers.set('foreign','lease-b');
 media.request=async()=>({streams:[{peerId:'owned',preset:[1280,720,24]},{peerId:'foreign',preset:[1920,1080,30]}]});
 assert.deepEqual(await media.statistics('lease-a'),{streams:[{preset:[1280,720,24]}]});assert.deepEqual(await media.statistics('unknown'),{streams:[]});await media.close();
});
test('obsolete media offer is closed before the response reaches the new desktop',async()=>{
 const media=new MediaHost({});media.start=async()=>{};let current=true,release;const entered=new Promise(resolve=>release=resolve);let deliver;
 const response=new Promise(resolve=>deliver=resolve),calls=[];
 media.request=async(route,body)=>{calls.push({route,body});if(route==='/offer'){release();return response}return {ok:true}};
 const pending=media.offer('old-lease',valid,()=>current);const failure=assert.rejects(pending,/失效/);
 await entered;current=false;deliver({peerId:'obsolete-peer',type:'answer',sdp:'answer'});await failure;
 assert.deepEqual(calls.map(call=>call.route),['/offer','/close']);assert.equal(media.peers.size,0);await media.close();
});
test('revoking a desktop lease cannot close another desktop media peer',async()=>{
 const media=new MediaHost({});media.start=async()=>{};let index=0;const closed=[];
 media.request=async(route,body)=>{if(route==='/offer')return {peerId:'peer-'+(++index),type:'answer',sdp:'answer'};closed.push(body.peerId);return {ok:true}};
 const a=await media.offer('lease-a',valid,()=>true),b=await media.offer('lease-b',valid,()=>true);
 media.revoke('lease-a');await Promise.resolve();assert.deepEqual(closed,[a.peerId]);assert.equal(media.peers.get(b.peerId),'lease-b');
 await media.closePeer(b.peerId,'lease-a');assert.equal(media.peers.get(b.peerId),'lease-b');await media.close();
});
test('malformed and oversized media input never starts the capture worker',async()=>{
 const media=new MediaHost({});let starts=0;media.start=async()=>{starts++};
 for(const body of [null,{...valid,type:'answer'},{...valid,sdp:'x'.repeat(200001)},{...valid,candidates:Array(33).fill({})}])await assert.rejects(media.offer('lease',body,()=>true));
 assert.equal(starts,0);await media.close();
});
test('expired lease is rejected before worker startup',async()=>{
 const media=new MediaHost({});let starts=0;media.start=async()=>{starts++};
 await assert.rejects(media.offer('expired',valid,()=>false),/失效/);assert.equal(starts,0);await media.close();
});
test('media response limit cancels the body before reading the remaining stream',async()=>{
 let pulls=0,canceled=false;
 const response=new Response(new ReadableStream({pull(controller){pulls++;controller.enqueue(new Uint8Array(200000));},cancel(){canceled=true}}));
 const media=new MediaHost({},{fetchResponse:async()=>response});
 await assert.rejects(media.request('/offer',valid),/超过限制/);assert.equal(canceled,true);assert.ok(pulls<=3);await media.close();
});
test('candidate validation rejects unbounded or foreign field types before startup',async()=>{
 const media=new MediaHost({});let starts=0;media.start=async()=>{starts++};
 for(const candidate of [null,{candidate:'x',sdpMid:'0',sdpMLineIndex:-1},{candidate:'x',sdpMid:4,sdpMLineIndex:0},{candidate:'x'.repeat(2049),sdpMid:'0',sdpMLineIndex:0}])
  await assert.rejects(media.offer('lease',{...valid,candidates:[candidate]},()=>true));
 assert.equal(starts,0);await media.close();
});
test('late negotiation for the same lease cannot replace a newer media stream',async()=>{
 const media=new MediaHost({});media.start=async()=>{};const pending=[];const closed=[];
 media.request=async(route,body)=>{if(route==='/offer')return new Promise(resolve=>pending.push(resolve));closed.push(body.peerId);return {ok:true}};
 const older=media.offer('same-lease',valid,()=>true);const rejected=assert.rejects(older,/失效/);
 while(pending.length<1)await new Promise(resolve=>setTimeout(resolve,0));
 const newer=media.offer('same-lease',valid,()=>true);
 while(pending.length<2)await new Promise(resolve=>setTimeout(resolve,0));
 pending[1]({peerId:'new-peer',type:'answer',sdp:'answer'});await newer;
 pending[0]({peerId:'old-peer',type:'answer',sdp:'answer'});await rejected;
 assert.deepEqual(closed,['old-peer']);assert.equal(media.peers.get('new-peer'),'same-lease');await media.close();
});
