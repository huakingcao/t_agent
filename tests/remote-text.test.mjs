import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NativeRemote} from '../src/native-remote.mjs';
test('remote text requires the current lease and reaches its desktop focus',async()=>{
 const inputs=[];const remote=new NativeRemote({},null,{call:async()=>{throw Error('Remote input must not change local window or clipboard')}},{textSender:async({text,current})=>{assert.equal(current(),true);inputs.push(text)}});
 remote.lease={id:'desktop',key:'current',expiry:Date.now()+10000,sockets:new Set()};
 try{
  assert.deepEqual(await remote.text({lease:'current',text:'中文 Windows 输入'}),{threadId:'desktop',ok:true});
  assert.deepEqual(inputs,['中文 Windows 输入']);
  await assert.rejects(remote.text({lease:'old',text:'wrong'}));
  await assert.throws(()=>remote.text({lease:'current',text:''}));
  await assert.throws(()=>remote.text({lease:'current',text:'x'.repeat(10001)}));
  assert.equal(inputs.length,1);
 }finally{remote.close()}
});
test('desktop change during input cannot acknowledge success to the old lease',async()=>{
 let remote;remote=new NativeRemote({},null,null,{textSender:async({current})=>{assert.equal(current(),true);remote.lease=null;assert.equal(current(),false)}});
 remote.lease={id:'old-chat',key:'old-lease',expiry:Date.now()+10000,sockets:new Set()};
 try{await assert.rejects(remote.text({lease:'old-lease',text:'sent'}));}finally{remote.close()}
});
