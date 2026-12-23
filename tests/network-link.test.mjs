import test from 'node:test';import assert from 'node:assert/strict';import {finished} from 'node:stream/promises';
import {NetworkLink} from '../scripts/network-link.mjs';
test('pipelined weak-network shaping retains byte order across timer jitter and flush',async()=>{
 let now=0,id=0;const timers=new Map(),link=new NetworkLink({clock:()=>now,schedule:callback=>{timers.set(++id,callback);return id;},cancel:key=>timers.delete(key)}),output=[];
 link.on('data',data=>output.push(...data));const complete=finished(link);
 for(let i=0;i<100;i++)link.write(Buffer.from([i]));link.end();assert.equal(timers.size,1);assert.deepEqual(output,[]);
 now=80;let [key,callback]=timers.entries().next().value;timers.delete(key);callback();assert.deepEqual(output,[]);assert.equal(timers.size,1);
 now=81;[key,callback]=timers.entries().next().value;timers.delete(key);callback();await complete;
 assert.deepEqual(output,Array.from({length:100},(_,i)=>i));assert.equal(link.queuedBytes,0);
});
test('disconnect cancels delayed data and the shaping timer',async()=>{
 let id=0;const timers=new Map(),link=new NetworkLink({schedule:callback=>{timers.set(++id,callback);return id;},cancel:key=>timers.delete(key)}),output=[];link.on('data',data=>output.push(data));
 link.write(Buffer.alloc(4096));assert.equal(timers.size,1);link.destroy();assert.equal(timers.size,0);assert.equal(link.queuedBytes,0);assert.deepEqual(output,[]);
});
