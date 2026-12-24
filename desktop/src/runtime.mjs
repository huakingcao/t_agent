import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
export async function installedRuntime(directory,{platform=process.platform,architecture=process.arch}={}){
 if(!path.isAbsolute(directory))throw new Error('Absolute runtime directory required');
 const manifest=JSON.parse(await fs.readFile(path.join(directory,'manifest.json'),'utf8'));
 if(manifest.schema!==1||manifest.platform!==platform||manifest.architecture!==architecture||manifest.stage!=='acceptance-pending')throw new Error('Installed runtime identity mismatch');
 const resolve=async(name)=>{
  const entry=manifest.components?.[name];
  if(!entry||typeof entry.path!=='string'||entry.path.includes('\\')||entry.path.includes(':')||entry.path.split('/').some(value=>!value||value==='..'||value==='.')||!entry.sha256?.match(/^[a-f0-9]{64}$/))throw new Error('Invalid runtime component: '+name);
  const file=path.resolve(directory,entry.path),realRoot=await fs.realpath(directory),realFile=await fs.realpath(file);
  if(!realFile.startsWith(realRoot+path.sep))throw new Error('Runtime component escapes installation');
  if(createHash('sha256').update(await fs.readFile(file)).digest('hex')!==entry.sha256)throw new Error('Installed runtime checksum mismatch: '+name);
  return file;
 };
 const server=await resolve('server'),network=await resolve('network'),python=await resolve('python'),browser=await resolve('browser');
 await resolve('media');await resolve('configuration');
 if(platform==='win32')await resolve('networkBridge');
 if(platform==='win32')await resolve('networkDriver');
  if(platform==='win32')await resolve('windowsDesktop');
 let windowsCaptureDirectory;
 if(platform==='win32'){
  windowsCaptureDirectory=path.dirname(await resolve('windowsCapture'));
  await resolve('windowsCapturePassword');await resolve('windowsCaptureManifest');
 }
 return {root:path.dirname(path.dirname(server)),network,python,browser,mediaDirectory:path.join(directory,'adapter/media'),windowsCaptureDirectory};
}
