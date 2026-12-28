// Sends production RFB events only to the explicitly owned Windows VM gateway.
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {OwnedRfbClient} from './owned-rfb-client.mjs';
if(process.env.TARS_TEST_OWNED_WINDOWS_VM!=='true')throw Error('Explicit owned Windows VM required');
const mode=process.argv[2];assert.ok(['text','replace','run','escape','lock'].includes(mode));
const base='http://127.0.0.1:3149',token=(await fs.readFile('.state/usability-1.0/windows-system-identity','utf8')).trim();
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:base};
const response=await fetch(base+'/api/remote/open',{method:'POST',headers,body:JSON.stringify({id:'desktop',controllerId:'owned-windows-shortcuts-test',seq:Date.now()})});
const lease=await response.json();assert.equal(response.status,200,JSON.stringify(lease));
const client=await new OwnedRfbClient({base,token,...lease}).connect();
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try{
 if(mode==='text'||mode==='replace'){
  if(mode==='text'){client.pointer(150,170,1);client.pointer(150,170,0)}else client.chord([0xffe3],97);
  await wait(250);
  const text=mode==='text'?'Desktop 中文 123\nSecond line':'Replaced 当前焦点';
  const result=await fetch(base+'/api/remote/text',{method:'POST',headers,body:JSON.stringify({lease:lease.lease,text})});
  assert.equal(result.status,200,await result.text());
 }else if(mode==='run')client.chord([0xffeb],114);
 else if(mode==='escape')client.chord([],0xff1b);
 else if(mode==='lock')client.chord([0xffeb],108);
 await wait(1800);
 const frame=await client.frame();
 await fs.writeFile('.state/usability-1.0/windows-shortcut-'+mode+'.bgra',frame.pixels);
 console.log(JSON.stringify({mode,executionOwner:lease.executionOwner,width:frame.width,height:frame.height,sent:true}));
}finally{client.close()}
