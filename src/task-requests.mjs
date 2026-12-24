import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
// Durable tombstones prevent an old delayed POST from running after its draft was released.
export class TaskRequests {
  constructor(config, files, codex, happy) { Object.assign(this,{config,files,codex,happy});this.active=new Map(); }
  file(id) { if(typeof id!=='string'||! /^[\w-]{10,100}$/.test(id))throw new Error('任务请求 ID 无效');return path.join(this.config.state,'task-requests',id+'.json'); }
  async read(id) { try{return JSON.parse(await fs.readFile(this.file(id),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;} }
  async save(id,value,exclusive=false) {const file=this.file(id);await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});if(exclusive)return fs.writeFile(file,JSON.stringify(value),{flag:'wx',mode:0o600});const temporary=file+'.tmp';await fs.writeFile(temporary,JSON.stringify(value),{mode:0o600});await fs.rename(temporary,file);}
  async receipt(id) {const record=await this.read(id);if(!record)return this.codex.receipt(id);if(record.phase==='uncertain'){const legacy=await this.codex.receipt(id);if(legacy.result)return legacy;}return {found:true,phase:record.phase,result:record.result||null,taskNotStarted:['rejected','cancelled'].includes(record.phase),error:record.error||null};}
  async release(id) {if(this.active.has(id))throw new Error('原请求仍在处理，请稍后核查');const receipt=await this.receipt(id);if(receipt.result||receipt.found&&!receipt.taskNotStarted)throw new Error('原请求可能已创建任务，请核查原会话，不能解除');await this.save(id,{phase:'cancelled'},!receipt.found);return {released:true,taskNotStarted:true};}
  async create(data) {
    const id=data.requestId;this.file(id);
    const fingerprint=createHash('sha256').update(JSON.stringify([data.directory,data.prompt,data.model||'',data.effort||'',data.backend||'desktop'])).digest('hex');
    const old=await this.read(id);
    if(old){if(old.fingerprint&&old.fingerprint!==fingerprint)throw new Error('原请求内容已锁定，请解除失败请求后重新创建');if(old.result)return old.result;const e=new Error(old.error||'原请求已记录，请核查回执');e.taskNotStarted=['rejected','cancelled'].includes(old.phase);throw e;}
    await this.save(id,{phase:'validating',fingerprint},true);
    const work=(async()=>{
      try{
        const {path:directory}=await this.files.resolve(data.directory,true);
        const result=await (data.backend==='happy'?this.happy:this.codex).create(directory,data.prompt,id,{model:data.model,effort:data.effort});
        await this.save(id,{phase:'accepted',fingerprint,result});return result;
      }catch(error){
        // Codex writes its dispatch marker before calling create_thread. A timeout after that
        // marker is uncertain and must never become permission to create a duplicate.
        let dispatched=true;
        try{if(data.backend==='happy'){await fs.access(path.join(this.config.state,'requests',id+'.json'));}else{const receipt=await this.codex.receipt(id);dispatched=receipt.found;}}catch(e){if(e.code==='ENOENT')dispatched=false;}
        error.taskNotStarted=!dispatched;
        await this.save(id,{phase:dispatched?'uncertain':'rejected',fingerprint,error:error.message});throw error;
      }
    })();this.active.set(id,work);try{return await work;}finally{this.active.delete(id);}
  }
}
