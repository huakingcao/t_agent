import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../src/server.mjs';

test('public media gateway requires pairing and the exact current desktop lease',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'tars-media-gateway-'));
 const state=path.join(root,'state');await fs.mkdir(state);
 const token='c'.repeat(64);
 const app=await createApp({state,roots:[root],codexHome:root,happyHome:root,token,desktopDisplay:null});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await app.close();await fs.rm(root,{recursive:true,force:true})});
 const base=`http://127.0.0.1:${app.server.address().port}`;
 let offers=0;app.media.offer=async()=>{offers++;return {peerId:'peer-a',type:'answer',sdp:'answer'}};
 const request=body=>({method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await fetch(base+'/api/remote/media/offer',{...request({lease:'old'}),headers:{'content-type':'application/json'}})).status,401);
 assert.equal((await fetch(base+'/api/remote/media/offer',request({lease:'old'}))).status,400);
 const lease={id:'desktop',controllerId:'current-controller',seq:1,key:'current',sockets:new Set(),expiry:Date.now()+10000};app.remote.lease=lease;
 assert.equal((await fetch(base+'/api/remote/media/offer',request({lease:'old'}))).status,400);
 assert.equal(offers,0);
 const response=await fetch(base+'/api/remote/media/offer',request({lease:'current',sdp:'offer',type:'offer',candidates:[]}));
 assert.equal(response.status,200);assert.equal(offers,1);
 app.remote.invalidate();assert.equal((await fetch(base+'/api/remote/media/close',request({lease:'current',peerId:'peer-a'}))).status,400);
 assert.equal(app.media.process,null);
});

test('declining audio keeps video available and prevents clients from forcing capture',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'hkaagent-audio-policy-'));
 const state=path.join(root,'state');await fs.mkdir(state);
 const token='d'.repeat(64);
 const app=await createApp({state,roots:[root],codexHome:root,happyHome:root,token,
  desktopDisplay:null,mediaPython:'/not-executed/python',mediaAudioEnabled:false});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await app.close();await fs.rm(root,{recursive:true,force:true})});
 const base=`http://127.0.0.1:${app.server.address().port}`,headers={authorization:'Bearer '+token};
 const lease={id:'desktop',controllerId:'owned',seq:1,key:'current',sockets:new Set(),expiry:Date.now()+10000};app.remote.lease=lease;
 assert.equal((await fetch(base+'/api/remote/media?lease=current')).status,401);
 assert.equal((await fetch(base+'/api/remote/media?lease=foreign',{headers})).status,400);
 const capabilities=await fetch(base+'/api/remote/media?lease=current',{headers}).then(r=>r.json());
 assert.equal(capabilities.enabled,true);assert.equal(capabilities.audio,false);
 let received;app.media.offer=async(_lease,body)=>{received=body;return {peerId:'owned',type:'answer',sdp:'answer'};};
 const response=await fetch(base+'/api/remote/media/offer',{method:'POST',headers:{...headers,'content-type':'application/json'},
  body:JSON.stringify({lease:'current',type:'offer',sdp:'offer',audio:true,audioEnabled:true})});
 assert.equal(response.status,200);assert.equal(received.audio,false);assert.equal(received.audioEnabled,false);
 await app.media.prepareOutput();assert.equal(app.media.outputProcess,null);
});
