import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {MachinePower,createPowerServer,nativePowerCommands} from '../src/machine-power.mjs';
const bootId='b'.repeat(64),token='a'.repeat(64);
const input=(requestId='owned-reboot-request-0001')=>({requestId,bootId,confirmation:'RESTART_COMPUTER'});
async function fixture(t,overrides={}){
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'hkaagent-power-'));t.after(()=>fs.rm(state,{recursive:true,force:true}));
 let now=1000000,calls=0;
 const power=new MachinePower(state,{bootId,clock:()=>now,execute:async()=>{calls++},...overrides});await power.init();
 return {state,power,calls:()=>calls,advance:ms=>now+=ms};
}
test('machine power persists intent before dispatch; duplicate requests never submit again across service and OS restarts',async t=>{
 const f=await fixture(t);assert.equal(f.power.status().lastRequest,null);
 assert.equal((await f.power.restart(input())).status,'scheduled');assert.equal(f.calls(),1);
 assert.equal((await f.power.restart(input())).deduplicated,true);assert.equal(f.calls(),1);
 for(const currentBoot of [bootId,'c'.repeat(64)]){
  const restored=new MachinePower(f.state,{bootId:currentBoot,execute:async()=>assert.fail('Must not reboot twice')});await restored.init();
  const receipt=await restored.restart(input());assert.equal(receipt.deduplicated,true);assert.equal(receipt.rebootObserved,currentBoot!==bootId);
  assert.equal(restored.lookup(input().requestId).currentBootId,currentBoot);
 }
});
test('explicit confirmation, current boot, parallel operations and frequency limits protect against accidental restart loops',async t=>{
 let release;const waiting=new Promise(resolve=>release=resolve);const f=await fixture(t,{execute:()=>waiting});
 for(const bad of [{...input(),requestId:'short'},{...input(),confirmation:'restart'},{...input(),bootId:'c'.repeat(64)}])await assert.rejects(f.power.restart(bad));
 const first=f.power.restart(input());await assert.rejects(f.power.restart(input('owned-reboot-request-0002')),/正在提交/);
 release();await first;await assert.rejects(f.power.restart(input('owned-reboot-request-0002')),/过于频繁/);
 f.advance(61000);await f.power.restart(input('owned-reboot-request-0002'));f.advance(61000);await f.power.restart(input('owned-reboot-request-0003'));f.advance(61000);
 await assert.rejects(f.power.restart(input('owned-reboot-request-0004')),/每小时/);
});
test('failed durable intent prevents OS command; command timeout remains uncertain and cannot replay',async t=>{
 const failure=await fixture(t,{save:async()=>{throw Error('disk full')}});
 await assert.rejects(failure.power.restart(input()),/未执行重启/);assert.equal(failure.calls(),0);assert.equal(failure.power.status().storageHealthy,false);
 const uncertain=await fixture(t,{execute:async()=>{throw Error('timeout with private command output')}});
 assert.equal((await uncertain.power.restart(input())).status,'uncertain');
 assert.equal((await uncertain.power.restart(input())).deduplicated,true);
 const restored=new MachinePower(uncertain.state,{bootId,execute:async()=>assert.fail('No replay')});await restored.init();
 assert.equal((await restored.restart(input())).status,'uncertain');
});
test('post-command persistence failure is honest; durable submitting intent blocks retry after process death',async t=>{
 const f=await fixture(t);const save=f.power.save;let writes=0;
 f.power.save=async(...args)=>{if(++writes===2)throw Error('disk full');return save(...args)};
 await assert.rejects(f.power.restart(input()),/可能已经生效/);assert.equal(f.calls(),1);
 const restored=new MachinePower(f.state,{bootId,execute:async()=>assert.fail('No replay')});await restored.init();
 assert.equal((await restored.restart(input())).status,'submitting');
});
test('corrupt ledger fails closed, never silently discards reboot identity',async t=>{
 const f=await fixture(t);await fs.writeFile(f.power.file,'not json');await assert.rejects(f.power.init());
 await fs.writeFile(f.power.file,JSON.stringify([{...input(),time:1,status:'arbitrary'}]));await assert.rejects(f.power.init(),/Invalid power ledger/);
});
test('independent HTTP control works with desktop and user services absent; auth, revocation, origin and bounded requests enforced',async t=>{
 const f=await fixture(t),cookie='d'.repeat(64),hash=createHash('sha256').update(cookie).digest('hex');
 await fs.writeFile(path.join(f.state,'browser-sessions.json'),JSON.stringify([[hash,Date.now()+60000]]));
 const server=createPowerServer({token,state:f.state,power:f.power});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
 const base='http://127.0.0.1:'+server.address().port,headers={Cookie:'happy_core='+cookie,'Content-Type':'application/json'};
 assert.equal((await fetch(base+'/power/api/status')).status,401);
 assert.equal((await fetch(base+'/power/api/status',{headers})).status,200);
 assert.equal((await fetch(base+'/power/api/status',{headers:{...headers,Origin:'https://foreign.example'}})).status,403);
 assert.equal((await fetch(base+'/power/api/restart',{method:'POST',headers:{Cookie:headers.Cookie},body:'{}'})).status,415);
 assert.equal((await fetch(base+'/power/api/restart',{method:'POST',headers,body:'x'.repeat(4097)})).status,413);
 const response=await fetch(base+'/power/api/restart',{method:'POST',headers,body:JSON.stringify(input())});assert.equal(response.status,202);assert.equal((await response.json()).rebootObserved,false);
 assert.equal((await(await fetch(base+'/power/api/receipt?requestId='+input().requestId,{headers})).json()).request.requestId,input().requestId);
 assert.equal(f.calls(),1);
 await fs.writeFile(path.join(f.state,'browser-sessions.json'),'[]');assert.equal((await fetch(base+'/power/api/status',{headers})).status,401);
 assert.equal((await fetch(base+'/power/api/status',{headers:{Authorization:'Bearer '+token}})).status,200);
 for(const route of ['/api/tasks','/power/api/shell','/power/api/shutdown'])assert.equal((await fetch(base+route,{headers:{Authorization:'Bearer '+token}})).status,404);
});
test('OS commands are fixed, delayed and detached from management service lifetime',()=>{
 const linux=nativePowerCommands('linux');const [program,args]=linux.restart(input().requestId);
 assert.equal(program,'/usr/bin/systemd-run');assert.ok(args.includes('--on-active=10s'));assert.deepEqual(args.slice(-4),['/usr/bin/systemctl','--no-block','--ignore-inhibitors','reboot']);
 const windows=nativePowerCommands('win32','C:\\Windows');assert.equal(windows.restart()[0],'C:\\Windows\\System32\\shutdown.exe');assert.deepEqual(windows.restart()[1].slice(0,3),['/r','/t','10']);
 assert.throws(()=>nativePowerCommands('win32','C:\\user-controlled'),/system directory/);assert.throws(()=>nativePowerCommands('darwin'),/Unsupported/);
});
