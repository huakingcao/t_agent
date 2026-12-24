import {spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';

/** Product-owned child lifetime. System service installation is a separate platform adapter. */
export class Supervisor extends EventEmitter {
  constructor({name, executable, args=[], env=process.env, restart=true, spawnProcess=spawn, clock=Date.now}) {
    super();Object.assign(this,{name,executable,args,env,restart,spawnProcess,clock});
    this.process=null;this.timer=null;this.stopped=true;this.attempts=[];this.generation=0;this.phase='stopped';
  }
  setPhase(phase,error=null){this.phase=phase;this.emit('status',{name:this.name,phase,error});}
  start(){if(!this.stopped)return;this.stopped=false;this.attempts=[];this.launch(++this.generation);}
  launch(generation){
    if(this.stopped||generation!==this.generation)return;
    const now=this.clock();this.attempts=this.attempts.filter(time=>now-time<3600000);
    if(this.attempts.length>=3){this.stopped=true;this.setPhase('failed','后台进程反复退出，已停止自动重启');return;}
    this.attempts.push(now);this.setPhase('starting');
    let child;try{child=this.spawnProcess(this.executable,this.args,{env:this.env,stdio:['ignore','pipe','pipe'],windowsHide:true});}
    catch(error){this.failed(generation);return;}
    this.process=child;let exited=false;
    child.once('spawn',()=>{if(generation===this.generation)this.setPhase('running');});
    // Never mirror upstream output: it may contain login URLs, node keys or private paths.
    for(const stream of [child.stdout,child.stderr])stream?.on('data',()=>{});
    const end=()=>{if(exited)return;exited=true;if(this.process===child)this.process=null;this.failed(generation);};
    child.once('exit',end);child.once('error',end);
  }
  failed(generation){
    if(this.stopped||generation!==this.generation)return;
    this.setPhase('disconnected','后台进程已退出');
    if(this.restart){this.timer=setTimeout(()=>{this.timer=null;this.launch(generation);},Math.min(15000,1000*2**(this.attempts.length-1)));this.timer.unref?.();}
  }
  async stop(){
    this.stopped=true;++this.generation;if(this.timer)clearTimeout(this.timer);this.timer=null;
    const child=this.process;this.process=null;
    if(child){await new Promise(resolve=>{let finished=false;const done=()=>{if(finished)return;finished=true;clearTimeout(force);resolve();};const force=setTimeout(()=>{child.kill('SIGKILL');done();},5000);child.once('exit',done);child.kill('SIGTERM');});}
    this.setPhase('stopped');
  }
}
