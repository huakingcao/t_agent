import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {NetworkCore} from '../desktop/src/network.mjs';
import {Supervisor} from '../desktop/src/supervisor.mjs';

if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Explicit architecture test mode is required');
const root=process.cwd(),binary=process.env.TARS_NETWORK_CORE_BINARY||path.join(root,'.state','prototype-tailscaled-linux');
await fs.access(binary);
const state=await fs.mkdtemp(path.join(root,'.state','desktop-network-recovery-'));
const core=new NetworkCore({binary,stateDirectory:path.join(state,'network')});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(message,condition,timeout=15000){const deadline=Date.now()+timeout;while(Date.now()<deadline){if(await condition())return;await sleep(50);}throw new Error(message);}
async function ready(){await until('Own bundled core never became ready',async()=>{try{return ['NeedsLogin','Stopped','NoState'].includes((await core.status()).BackendState);}catch{return false;}});}
const events=[];let failing;
try {
 const [first,second]=await Promise.all([core.prepare({userspace:true}),core.prepare({userspace:true})]);assert.equal(first,second);
 first.on('status',event=>events.push(event));first.start();await ready();
 const pid=first.process.pid;
 first.start();await core.prepare({userspace:true});assert.equal(first.process.pid,pid);
 first.process.kill('SIGKILL');
 await until('Crash did not produce a new owned process',()=>first.process?.pid&&first.process.pid!==pid);await ready();
 const recoveredPid=first.process.pid;
 first.process.kill('SIGKILL');await until('Second crash was not observed',()=>first.process===null);
 await core.stop();await sleep(1500);
 assert.equal(first.process,null);assert.equal(first.timer,null);assert.equal(first.phase,'stopped');
 first.start();await ready();await core.stop();
 assert.equal(first.process,null);
 failing=new Supervisor({name:'invalid-core-test',executable:binary,args:['--tars-agent-intentionally-invalid-test-flag'],restart:true});
 const failures=[];failing.on('status',event=>failures.push(event));failing.start();
 await until('Repeated failures did not reach a finite recovery limit',()=>failing.phase==='failed');
 assert.equal(failing.process,null);assert.equal(failing.timer,null);assert.equal(failing.stopped,true);
 const before=failing.generation;failing.start();assert.ok(failing.generation>before);await failing.stop();
 await fs.writeFile(path.join(state,'result.json'),JSON.stringify({stage:'architecture-recovery-poc',recovered:true,duplicateStartKeepsPid:true,stopCancelsRecovery:true,manualRestart:true,boundedRepeatedFailures:true,nodeJoined:false,systemServiceBootTest:false,events,failures},null,2)+'\n');
 console.log('Bundled desktop core recovered from a real process crash; duplicate start, stop cancellation, manual restart and finite failure limit passed. No tailnet node joined.');
} finally {await failing?.stop();await core.stop();}
