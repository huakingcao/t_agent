import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {installedRuntime} from './runtime.mjs';
import {InstalledWorkstationClient} from './installed-workstation.mjs';
import {NetworkCore} from './network.mjs';

/** A registered process is not yet a usable installation. Wait for authenticated endpoints. */
export async function waitForInstallation({runtimeDirectory,workstationState,timeout=45000}){
 const runtime=await installedRuntime(runtimeDirectory);
 const workstation=new InstalledWorkstationClient({root:runtime.root,stateDirectory:workstationState});
 const network=new NetworkCore({binary:runtime.network,stateDirectory:workstationState,systemService:true,
  ...(process.platform==='linux'?{socketPath:'/run/tars-agent-network/core.sock'}:{})});
 const deadline=Date.now()+timeout;
 let workstationReady=false,networkReady=false;
 while(Date.now()<deadline){
  [workstationReady,networkReady]=await Promise.all([
   workstation.status().then(result=>result.ok===true,()=>false),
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
