import path from 'node:path';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {installedRuntime} from './runtime.mjs';
import {NetworkCore} from './network.mjs';

/** A registered process is not yet a usable installation. Wait for authenticated endpoints. */
export async function waitForInstallation({runtimeDirectory,workstationState,timeout=45000}){
 const runtime=await installedRuntime(runtimeDirectory);
 // Read the interactive service's identity only. An elevated installer must never
 // create its key/configuration under a different Windows user's ownership.
 const workstationStatus=async()=>{
  const file=await fs.open(path.join(workstationState,'access-token'),'r');let token;
  try{if((await file.stat()).size>128)throw new Error('Invalid workstation identity');token=(await file.readFile('utf8')).trim()}
  finally{await file.close()}
  if(!/^[a-f0-9]{64}$/.test(token))throw new Error('Invalid workstation identity');
  const response=await fetch('http://127.0.0.1:3190/control/api/status',{
   headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(3000)});
  if(!response.ok){await response.body?.cancel();return false}
  const reader=response.body.getReader();const chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536)throw new Error('Installed status exceeds limit');chunks.push(Buffer.from(value))}}
  catch(error){await reader.cancel().catch(()=>{});throw error}finally{reader.releaseLock()}
  return JSON.parse(Buffer.concat(chunks).toString()).ok===true;
 };
 const network=new NetworkCore({binary:runtime.network,stateDirectory:workstationState,systemService:true,
  ...(process.platform==='linux'?{socketPath:'/run/tars-agent-network/core.sock'}:{})});
 const deadline=Date.now()+timeout;
 let workstationReady=false,networkReady=false;
 while(Date.now()<deadline){
  [workstationReady,networkReady]=await Promise.all([
   workstationStatus().catch(()=>false),
   network.status().then(result=>!!result.BackendState,()=>false)
  ]);
  if(workstationReady&&networkReady)return {workstationReady,networkReady};
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 throw new Error('Installed services are not ready: '+JSON.stringify({workstationReady,networkReady}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 const [runtimeDirectory,workstationState]=process.argv.slice(2);
 console.log(JSON.stringify(await waitForInstallation({runtimeDirectory,workstationState})));
}
