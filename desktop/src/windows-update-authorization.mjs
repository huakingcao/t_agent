import fs from 'node:fs/promises';
import {authorizeUpdate} from './update-authorization.mjs';

// Invoked only by the protected PowerShell updater, after its installation ACL
// checks and while its exclusive policy lock is held. This module never writes.
async function metadata(file,optional=false){
 let handle;
 try{
  handle=await fs.open(file,'r');const stat=await handle.stat();
  if(!stat.isFile()||stat.size>16384)throw new Error('Invalid bounded release metadata');
  return await handle.readFile('utf8');
 }catch(error){if(optional&&error.code==='ENOENT')return null;throw error}
 finally{await handle?.close()}
}
const [policyFile,previousFile,manifestFile]=process.argv.slice(2);
if(process.platform!=='win32'||process.argv.length!==5)throw new Error('Protected Windows publisher authorization required');
const policy=JSON.parse(await metadata(policyFile)),previous=await metadata(previousFile,true),envelope=await metadata(manifestFile);
console.log(JSON.stringify(authorizeUpdate(envelope,{policy,previous:previous?JSON.parse(previous):null,platform:'win32',architecture:process.arch})));
