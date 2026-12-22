import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CodexApp,pipeRequest} from '../src/codex-app.mjs';

test('desktop transport handles fragmented frames and disconnects',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'tars-ipc-')),socket=process.platform==='win32'?'\\\\.\\pipe\\tars-test-'+path.basename(dir):path.join(dir,'app.sock');
  const server=net.createServer(s=>s.once('data',()=>{const payload=Buffer.from(JSON.stringify({result:{ok:true}})),head=Buffer.alloc(4);head.writeUInt32LE(payload.length);s.write(head.subarray(0,2));setTimeout(()=>s.end(Buffer.concat([head.subarray(2),payload])),5);}));
  await new Promise(r=>server.listen(socket,r));
  try{assert.deepEqual(await pipeRequest(socket,'tools/list',{}),{ok:true});}finally{await new Promise(r=>server.close(r));}
  const closed=net.createServer(s=>s.once('data',()=>s.destroy()));await new Promise(r=>closed.listen(socket,r));
  try{await assert.rejects(pipeRequest(socket,'tools/list',{}),/断开/);}finally{await new Promise(r=>closed.close(r));await fs.rm(dir,{recursive:true});}
});
test('desktop messages preserve target settings and deduplicate across restarts',async()=>{
  const state=await fs.mkdtemp(path.join(os.tmpdir(),'tars-messages-'));let calls=0;
  const make=()=>{const a=new CodexApp({state},{});a.read=async()=>({thread:{kind:'codex'}});a.call=async(tool,args)=>{assert.equal(tool,'send_message_to_thread');assert.equal(args.threadId,'thread-123456');assert.equal(args.model,undefined);calls++;return {threadId:args.threadId};};return a;};
  try{await make().message('thread-123456','test','request-123456');await make().message('thread-123456','test','request-123456');assert.equal(calls,1);await assert.rejects(make().message('thread-123456','other','request-123456'),/其他消息/);
  await fs.writeFile(path.join(state,'desktop-messages','uncertain-123456.json'),JSON.stringify({id:'thread-123456',prompt:'test'}));await assert.rejects(make().message('thread-123456','test','uncertain-123456'),/未确认/);assert.equal(calls,1);
  }finally{await fs.rm(state,{recursive:true});}
});
test('desktop bridge refuses arbitrary tools before connecting',async()=>{
  const a=new CodexApp({},{});await assert.rejects(a.call('delete_thread',{}),/不允许/);
});
