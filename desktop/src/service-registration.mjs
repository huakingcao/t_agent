import fs from 'node:fs/promises';
import path from 'node:path';

/** Protected installation metadata binds the UI to its installed service owner and state. */
export function parseServiceRegistration(text,{platform,owner}){
 if(Buffer.byteLength(text)>4096)throw new Error('Installed service registration exceeds limit');
 const value=JSON.parse(text);
 const paths=platform==='win32'?path.win32:path.posix;
 if(!['linux','win32'].includes(platform)||value.schema!==1||value.platform!==platform||
    typeof owner!=='string'||value.owner!==owner)throw new Error('Installed service belongs to another desktop user or platform');
 if(typeof value.workstationState!=='string'||!paths.isAbsolute(value.workstationState)||
    /[\r\n\0]/.test(value.workstationState)||paths.normalize(value.workstationState)!==value.workstationState)
  throw new Error('Invalid installed workstation state path');
 return {workstationState:value.workstationState,systemService:true,...value.systemDesktop===true?{systemDesktop:true}:{},
  ...(platform==='linux'?{socketPath:'/run/tars-agent-network/core.sock'}:{})};
}

export async function readServiceRegistration(resources,identity){
 const file=path.join(resources,'tars-service/service-registration.json');
 let handle;
 try{
  handle=await fs.open(file,'r');
  if((await handle.stat()).size>4096)throw new Error('Installed service registration exceeds limit');
  return parseServiceRegistration(await handle.readFile('utf8'),identity);
 }catch(error){if(error.code==='ENOENT')return null;throw error}
 finally{await handle?.close()}
}
