import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
if(process.platform!=='linux'||process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned isolated Linux service test required');
const root=process.cwd(),target=JSON.parse(await fs.readFile(path.join(root,'.state/isolated-desktop-target.json')));
if(target.display!==':98')throw new Error('Refusing user desktop');process.kill(target.pid,0);
const state=await fs.mkdtemp(path.join(root,'.state/user-service-test-')),runtime=path.join(root,'.state/desktop-bundle/linux-x64');
const config={host:'127.0.0.1',port:3188,roots:[state],desktopDisplay:':98'};
await fs.writeFile(path.join(state,'workstation.json'),JSON.stringify(config),{mode:0o600});
const probe=async token=>{try{const response=await fetch('http://127.0.0.1:3188/api/tasks/receipt?requestId=user-service-owned-check',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(1000)});return response.ok&&(await response.json()).found===false}catch{return false}};
// Refuse to contend with an existing service, including anything unrelated to this test.
try{await fetch('http://127.0.0.1:3188/api/health',{signal:AbortSignal.timeout(500)});throw new Error('Test port already used')}catch(error){if(error.message==='Test port already used')throw error}
let child,exit;
async function launch(){
 child=spawn(process.execPath,[path.join(root,'desktop/src/desktop-service.mjs'),'workstation',runtime,state],{env:{...process.env,DISPLAY:':98'},stdio:['ignore','ignore','pipe']});
 let logs='';child.stderr.on('data',chunk=>{if(logs.length<65536)logs+=chunk});
 exit=new Promise(resolve=>child.once('exit',code=>resolve(code)));child.once('error',()=>{});
 const deadline=Date.now()+20000;while(Date.now()<deadline){
  const token=await fs.readFile(path.join(state,'access-token'),'utf8').catch(()=>null);
  if(token&&await probe(token.trim()))return token.trim();
  if(child.exitCode!==null)break;await new Promise(resolve=>setTimeout(resolve,100));
 }
 await fs.writeFile(path.join(root,'.state/user-service-start-error.log'),logs,{mode:0o600});throw new Error('User service not ready; inspect private test log');
}
async function stop(){if(child?.exitCode===null&&child?.signalCode===null){child.kill('SIGTERM');let timer;await Promise.race([exit,new Promise((_,reject)=>{timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('User service did not terminate cleanly'))},10000)})]).finally(()=>clearTimeout(timer))}}
try{
 const first=await launch();await stop();if(await probe(first))throw new Error('Child adapter survived user service stop');
 const second=await launch();if(first!==second)throw new Error('Service restart lost pairing identity');
 await stop();if(await probe(second))throw new Error('Child adapter survived second stop');
 console.log('Actual unprivileged workstation service starts from staged runtime, preserves pairing across restart, and terminates its adapter on SIGTERM. No system service installed or user desktop accessed.');
}finally{await stop();await fs.rm(state,{recursive:true,force:true})}
