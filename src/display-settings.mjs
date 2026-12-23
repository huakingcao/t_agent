import {randomUUID} from 'node:crypto';import fs from 'node:fs/promises';
export function parseRandr(text) {
  const outputs=[];let output;
  for(const line of text.split('\n')) {
    const head=line.match(/^(\S+) connected(?: primary)?(?: (\d+)x(\d+)\+(-?\d+)\+(-?\d+))?/);
    if(head){output={id:head[1],modes:[],current:null};outputs.push(output);continue;}
    if(/^\S/.test(line)){output=null;continue;}
    const mode=line.match(/^\s+(\d+x\d+)\s+(.+)$/);
    if(!output||!mode)continue;
    const [width,height]=mode[1].split('x').map(Number);if(width*height>16*1024*1024)continue;
    if(!output.modes.some(m=>m.id===mode[1]))output.modes.push({id:mode[1],width,height});if(mode[2].includes('*'))output.current=mode[1];
  }
  return {outputs:outputs.filter(o=>o.current),supported:outputs.some(o=>o.current&&o.modes.length>1)};
}
// Workstation-wide, durable transaction. Lost clients and service restarts restore the old mode.
export class DisplaySettings {
  constructor(desktop,{timeout=20000,stateFile}={}){
    this.desktop=desktop;this.timeout=timeout;this.stateFile=stateFile;this.pending=null;this.queue=Promise.resolve();
    this.ready=this.recover();
  }
  async recover(){
    if(!this.stateFile)return;
    try{const p=JSON.parse(await fs.readFile(this.stateFile,'utf8'));if(typeof p.output!=='string'||typeof p.previous!=='string'||typeof p.id!=='string')throw new Error('显示恢复记录无效');this.pending=p;await this.restore();}
    catch(error){if(error.code==='ENOENT')return;if(this.pending){this.pending.error='服务恢复分辨率失败，请检查工作机显示驱动';this.schedule(5000);return;}throw error;}
  }
  serial(operation){const result=this.queue.then(operation);this.queue=result.catch(()=>{});return result;}
  async save(p){if(this.stateFile){if(p){await fs.writeFile(this.stateFile+'.tmp',JSON.stringify(p),{mode:0o600});await fs.rename(this.stateFile+'.tmp',this.stateFile);}else await fs.rm(this.stateFile,{force:true});}}
  async list(){await this.ready;return {...await this.desktop.displayModes(),pending:this.pending?{id:this.pending.id,expiresAt:this.pending.expiresAt,error:this.pending.error}:null};}
  schedule(delay){const p=this.pending;if(!p)return;p.timer=setTimeout(()=>this.serial(()=>this.restore()).catch(()=>{if(this.pending){this.pending.error='原模式恢复失败，请检查工作机显示驱动';this.schedule(5000);}}),delay);p.timer.unref();}
  change(args){return this.serial(async()=>{
    await this.ready;if(this.pending)throw new Error('上一次分辨率更改尚未确认或恢复，请确认或等待自动恢复');
    const data=await this.desktop.displayModes(),output=data.outputs.find(o=>o.id===args.output);
    if(!output||!output.modes.some(m=>m.id===args.mode))throw new Error('工作机不支持此显示模式，请刷新列表');
    if(output.current===args.mode)return {ok:true,unchanged:true};
    const pending={id:randomUUID(),output:output.id,previous:output.current,expiresAt:Date.now()+this.timeout};await this.save(pending);this.pending=pending;
    try{await this.desktop.setDisplayMode(output.id,args.mode);const updated=await this.desktop.displayModes();if(updated.outputs.find(o=>o.id===output.id)?.current!==args.mode)throw new Error('工作机未应用此分辨率');}
    catch(error){try{await this.restore();}catch{this.pending.error='分辨率恢复失败';this.schedule(5000);}throw error;}
    this.schedule(this.timeout);return {ok:true,id:pending.id,expiresAt:pending.expiresAt};
  });}
  confirm(id){return this.serial(async()=>{await this.ready;if(!this.pending||this.pending.id!==id||Date.now()>this.pending.expiresAt||this.pending.error)throw new Error('分辨率确认已过期，请等待原设置恢复');await this.save(null);clearTimeout(this.pending.timer);this.pending=null;return {ok:true};});}
  async restore(){const pending=this.pending;if(!pending)return;clearTimeout(pending.timer);await this.desktop.setDisplayMode(pending.output,pending.previous);await this.save(null);this.pending=null;}
}
