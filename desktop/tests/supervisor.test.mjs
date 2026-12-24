import {test} from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';
import {Supervisor} from '../src/supervisor.mjs';
test('one owned process, stop cancels stale child and restart',async()=>{
 let count=0;const child=new EventEmitter();child.kill=()=>{queueMicrotask(()=>child.emit('exit'));};
 const supervisor=new Supervisor({name:'test',executable:'/test/core',spawnProcess:()=>{count++;queueMicrotask(()=>child.emit('spawn'));return child;}});
 supervisor.start();supervisor.start();await new Promise(resolve=>setImmediate(resolve));assert.equal(count,1);assert.equal(supervisor.phase,'running');
 await supervisor.stop();assert.equal(supervisor.phase,'stopped');assert.equal(supervisor.process,null);assert.equal(supervisor.timer,null);
 child.emit('error',new Error('late'));assert.equal(supervisor.phase,'stopped');
});
test('output does not expose auth state, failed spawn is bounded',async()=>{
 const stdout=new EventEmitter(),stderr=new EventEmitter(),child=new EventEmitter();Object.assign(child,{stdout,stderr,kill:()=>{queueMicrotask(()=>child.emit('exit'));}});
 const supervisor=new Supervisor({name:'test',executable:'/test/core',restart:false,spawnProcess:()=>child});const statuses=[];supervisor.on('status',status=>statuses.push(status));
 supervisor.start();stdout.emit('data',Buffer.from('SECRET_KEY'));stderr.emit('data',Buffer.from('PRIVATE_LOGIN_URL'));child.emit('error',new Error('SECRET_ERROR'));child.emit('exit');
 assert.equal(supervisor.phase,'disconnected');assert.equal(supervisor.process,null);assert.equal(supervisor.timer,null);assert.equal(JSON.stringify(statuses).includes('SECRET'),false);await supervisor.stop();
});
