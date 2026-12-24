import fs from 'node:fs/promises';
import path from 'node:path';
import {prepareUpdateDownload} from './update-download.mjs';

/** Owns preparation independently of a settings page. Privileged handoff is separate. */
export class UpdateController {
 constructor({directory,identity,fetcher}){
  if(!path.isAbsolute(directory||''))throw new Error('Absolute update cache required');
  this.directory=directory;this.identity=identity;this.fetcher=fetcher;this.state={phase:'idle'};this.prepared=null;this.abort=null;
 }
 status(){return structuredClone(this.state)}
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
 async install(handoff){
  if(this.abort||!this.prepared||this.state.phase!=='prepared')throw new Error('No verified update is ready');
  this.state={...this.state,phase:'installing'};
  try{await handoff(this.prepared);return this.status()}
  catch(error){this.state={...this.state,phase:'prepared',error:String(error.message).slice(0,512)};throw error}
 }
}
