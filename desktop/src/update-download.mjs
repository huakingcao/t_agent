import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {verifyUpdateManifest} from './update-manifest.mjs';

const REDIRECTS=new Set([301,302,303,307,308]);
function redirectTarget(location,previous){
 const url=new URL(location,previous);
 if(url.protocol!=='https:'||url.username||url.password||url.hash||url.port||
  !['github.com','release-assets.githubusercontent.com'].includes(url.hostname))throw new Error('Untrusted release download redirect');
 if(url.hostname==='github.com'&&(!url.pathname.startsWith('/huakingcao/t_agent/releases/download/')||url.search))throw new Error('Release redirect leaves the configured repository');
 return url.href;
}

/** Download preparation only. The privileged installer must reverify this snapshot. */
export async function prepareUpdateDownload(envelope,identity,{directory,signal,timeoutMs=120000,fetcher=globalThis.fetch,onProgress=()=>{}}={}){
 // Authenticate metadata before creating a file or contacting an artifact server.
 const release=verifyUpdateManifest(envelope,identity);
 if(!path.isAbsolute(directory||'')||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>600000)throw new Error('Explicit bounded update preparation required');
 const controller=new AbortController();
 const cancel=()=>controller.abort(signal.reason);
 if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
 const timer=setTimeout(()=>controller.abort(new Error('Release download timed out')),timeoutMs);
 timer.unref?.();
 let handle,file,complete=false;
 try{
  controller.signal.throwIfAborted();
  const item=await fs.lstat(directory);
  if(!item.isDirectory()||item.isSymbolicLink())throw new Error('Update preparation directory must be a real directory');
  let url=release.artifact.url,response;
  for(let redirects=0;;redirects++){
   controller.signal.throwIfAborted();
   response=await fetcher(url,{redirect:'manual',signal:controller.signal,headers:{'Accept-Encoding':'identity'}});
   if(!REDIRECTS.has(response.status))break;
   const location=response.headers.get('location');await response.body?.cancel();
   if(!location||redirects>=3)throw new Error('Release redirect limit exceeded');
   url=redirectTarget(location,url);
  }
  if(response.status!==200){await response.body?.cancel();throw new Error('Release download returned an unsuccessful status');}
  const length=response.headers.get('content-length'),encoding=response.headers.get('content-encoding');
  if((length!==null&&length!==String(release.artifact.bytes))||(encoding&&encoding!=='identity')){
   await response.body?.cancel();throw new Error('Release download length or encoding differs from signed metadata');
  }
  if(!response.body)throw new Error('Release download has no body');
  file=path.join(directory,'release-'+randomBytes(16).toString('hex')+'.archive');
  handle=await fs.open(file,'wx',0o600);
  const hash=createHash('sha256');let bytes=0;
  for await(const chunk of response.body){
   controller.signal.throwIfAborted();
   bytes+=chunk.byteLength;
   if(bytes>release.artifact.bytes)throw new Error('Release download exceeds signed length');
   hash.update(chunk);await handle.writeFile(chunk);
   onProgress(Object.freeze({phase:'downloading',bytes,total:release.artifact.bytes}));
  }
  controller.signal.throwIfAborted();
  if(bytes!==release.artifact.bytes||hash.digest('hex')!==release.artifact.sha256)throw new Error('Release download does not match the signed artifact');
  await handle.sync();await handle.close();handle=null;
  complete=true;
  return Object.freeze({release,archive:file});
 }finally{
  clearTimeout(timer);signal?.removeEventListener('abort',cancel);
  await handle?.close();
  if(file&&!complete)await fs.rm(file,{force:true});
 }
}
