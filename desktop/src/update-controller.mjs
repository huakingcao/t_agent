import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {verifyUpdateManifest} from './update-manifest.mjs';
import path from 'node:path';
import {prepareUpdateDownload} from './update-download.mjs';

async function boundedText(file){
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
 try{
  const info=await handle.stat();if(!info.isFile()||info.size>16384)throw new Error('Invalid update preparation metadata');
  const bytes=Buffer.alloc(16385),result=await handle.read(bytes,0,bytes.length,0);
  if(result.bytesRead>16384)throw new Error('Update preparation metadata exceeds limit');
  return bytes.subarray(0,result.bytesRead).toString('utf8');
 }finally{await handle.close()}
}
async function checkArchive(file,release){
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
 try{
  const info=await handle.stat();if(!info.isFile()||info.size!==release.artifact.bytes)throw new Error('Prepared update size changed');
  const hash=createHash('sha256'),buffer=Buffer.alloc(1024*1024);let size=0;
  for(;;){const {bytesRead}=await handle.read(buffer,0,buffer.length,null);if(!bytesRead)break;
   size+=bytesRead;if(size>release.artifact.bytes)throw new Error('Prepared update grew beyond signed length');hash.update(buffer.subarray(0,bytesRead));
  }
  if(size!==release.artifact.bytes||hash.digest('hex')!==release.artifact.sha256)throw new Error('Prepared update changed');
 }finally{await handle.close()}
}

/** Owns preparation independently of a settings page. Privileged handoff is separate. */
export class UpdateController {
 constructor({directory,identity,fetcher}){
  if(!path.isAbsolute(directory||''))throw new Error('Absolute update cache required');
  this.directory=directory;this.identity=identity;this.fetcher=fetcher;this.state={phase:'idle'};this.prepared=null;this.abort=null;
 }
 status(){return structuredClone(this.state)}
 async restore(){
  if(this.abort||this.prepared||this.state.phase!=='idle')throw new Error('Update preparation is already initialized');
  let receiptRead=false;
  try{
   const receiptText=await boundedText(path.join(this.directory,'prepared.json'));receiptRead=true;
   const receipt=JSON.parse(receiptText);
   if(receipt.schema!==1||typeof receipt.archive!=='string'||!/^release-[a-f0-9]{32}\.archive$/.test(receipt.archive))throw new Error('Invalid prepared update identity');
   const archive=path.join(this.directory,receipt.archive),manifest=archive+'.manifest.json';
   const release=verifyUpdateManifest(await boundedText(manifest),{...this.identity,currentSequence:0});
   if(release.sequence<=this.identity.currentSequence){
    await fs.rm(archive,{force:true});await fs.rm(manifest,{force:true});await fs.rm(path.join(this.directory,'prepared.json'),{force:true});
    this.state={phase:'idle',message:'上次准备的版本已安装，旧更新缓存已清理'};return this.status();
   }
   await checkArchive(archive,release);
   this.prepared={archive,manifest,release};
   this.state={phase:'prepared',version:release.version,sourceCommit:release.sourceCommit,sequence:release.sequence,bytes:release.artifact.bytes};
  }catch(error){
   if(error.code!=='ENOENT'||receiptRead)this.state={phase:'failed',error:'已有更新缓存未通过重新验证，请重新准备更新'};
  }
  return this.status();
 }
 async saveReceipt(prepared){
  const file=path.join(this.directory,'prepared.json'),temporary=file+'.'+randomBytes(12).toString('hex')+'.tmp';let handle;
  try{
   handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(JSON.stringify({schema:1,archive:path.basename(prepared.archive)}));
   await handle.sync();await handle.close();handle=null;await fs.rename(temporary,file);
  }finally{await handle?.close();await fs.rm(temporary,{force:true});}
 }

 async prepare(envelope){
  if(this.abort||this.state.phase==='installing')throw new Error('An update operation is already in progress');
  this.abort=new AbortController();const controller=this.abort;
  const previous=this.prepared;let next=null;
  this.state={phase:'verifying'};
  try{
   await fs.mkdir(this.directory,{recursive:true,mode:0o700});
   const result=await prepareUpdateDownload(envelope,this.identity,{directory:this.directory,signal:controller.signal,fetcher:this.fetcher,
    onProgress:progress=>{this.state={...progress,phase:'downloading'}}});
   next=result;
   const manifest=result.archive+'.manifest.json';
   try{await fs.writeFile(manifest,envelope,{flag:'wx',mode:0o600})}catch(error){await fs.rm(result.archive,{force:true});throw error}
   await this.saveReceipt({...result,manifest});
   this.prepared={...result,manifest};
   if(previous)await Promise.allSettled([fs.rm(previous.archive,{force:true}),fs.rm(previous.manifest,{force:true})]);
   this.state={phase:'prepared',version:result.release.version,sourceCommit:result.release.sourceCommit,sequence:result.release.sequence,bytes:result.release.artifact.bytes};
   return this.status();
  }catch(error){
   if(next){await fs.rm(next.archive,{force:true});await fs.rm(next.archive+'.manifest.json',{force:true});}
   this.prepared=previous;
   this.state={phase:previous?'prepared':controller.signal.aborted?'cancelled':'failed',
    ...previous?{version:previous.release.version,sourceCommit:previous.release.sourceCommit,sequence:previous.release.sequence,bytes:previous.release.artifact.bytes}:{},
    error:controller.signal.aborted?'更新准备已取消':String(error.message).slice(0,512)};
   throw error;
  }finally{if(this.abort===controller)this.abort=null;}
 }
 cancel(){if(this.state.phase==='installing')throw new Error('服务切换已经开始，请等待系统恢复完成');this.abort?.abort(new Error('Update preparation cancelled'));return this.status()}
 resumeInstall(){
  if(!this.prepared||this.abort||this.state.phase!=='prepared')throw new Error('No verified installation handoff to restore');
  this.state={...this.state,phase:'installing'};return this.status();
 }
 observeInstallation({phase,message=''}){
  if(!['completed','failed'].includes(phase)||typeof message!=='string')throw new Error('Invalid installation outcome');
  if(this.state.phase!=='installing')return this.status();
  this.state={...this.state,phase,...phase==='failed'?{error:message.slice(0,512)}:{message:'系统更新已完成'}};
  return this.status();
 }
 async install(handoff){
  if(this.abort||!this.prepared||this.state.phase!=='prepared')throw new Error('No verified update is ready');
  this.state={...this.state,phase:'installing'};
  try{await handoff(this.prepared);return this.status()}
  catch(error){this.state={...this.state,phase:'prepared',error:String(error.message).slice(0,512)};throw error}
 }
}
