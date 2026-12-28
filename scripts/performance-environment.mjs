import fs from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

// Observe shared-host contention without reading command arguments or changing user processes.
export async function observePerformanceEnvironment(file,runId) {
 const run=promisify(execFile);
 const hz=Number((await run('getconf',['CLK_TCK'])).stdout.trim());
 const output=await fs.open(file,'wx',0o600);
 let stopped=false,timer,previous=null,round=0,pending=Promise.resolve();
 async function sample(){
  const mono=Number(process.hrtime.bigint()/1000000n),cpuRows=(await fs.readFile('/proc/stat','utf8')).split('\n').filter(s=>/^cpu\d* /.test(s)).map(s=>s.trim().split(/\s+/));
  const cpu=cpuRows[0].slice(1).map(Number),cores=cpuRows.slice(1).map(r=>({name:r[0],values:r.slice(1).map(Number)}));
  const processes=new Map();
  for(const name of await fs.readdir('/proc'))if(/^\d+$/.test(name)){
   try{const raw=await fs.readFile('/proc/'+name+'/stat','utf8'),end=raw.lastIndexOf(')'),fields=raw.slice(end+2).split(' ');
    processes.set(name,{pid:Number(name),name:raw.slice(raw.indexOf('(')+1,end),ticks:Number(fields[11])+Number(fields[12])});
   }catch{} // Processes may exit between enumeration and reading.
  }
  const row={runId,utc:new Date().toISOString(),monotonicMs:mono,
   load:(await fs.readFile('/proc/loadavg','utf8')).trim(),
   pressure:await fs.readFile('/proc/pressure/cpu','utf8').catch(()=>null)};
  if(previous){const seconds=(mono-previous.mono)/1000,total=cpu.slice(0,8).reduce((a,b,i)=>a+b-previous.cpu[i],0);
   row.cpuBusyPercent=total>0?100*(1-(cpu[3]-previous.cpu[3]+cpu[4]-previous.cpu[4])/total):null;
   row.ioWaitPercent=total>0?100*(cpu[4]-previous.cpu[4])/total:null;
   row.cores=cores.map((c,i)=>{const old=previous.cores[i]?.values;
    const total=old?c.values.slice(0,8).reduce((a,b,n)=>a+b-old[n],0):0;
    return {name:c.name,busyPercent:total>0?100*(1-(c.values[3]-old[3]+c.values[4]-old[4])/total):null};
   });
   row.processes=[...processes.values()].flatMap(p=>{
    const old=previous.processes.get(String(p.pid));return old&&p.ticks>=old.ticks?[{pid:p.pid,name:p.name,cpuPercent:100*(p.ticks-old.ticks)/hz/seconds}]:[];
   }).sort((a,b)=>b.cpuPercent-a.cpuPercent).slice(0,12);
  }
  if(round++%5===0)row.gpu=await run('nvidia-smi',['--query-gpu=pstate,clocks.gr,clocks.mem,utilization.gpu,memory.used','--format=csv,noheader'],{timeout:2000}).then(r=>r.stdout.trim(),()=>null);
  await output.write(JSON.stringify(row)+'\n');previous={mono,cpu,cores,processes};
 }
 function schedule(){if(stopped)return;pending=sample().catch(async e=>{await output.write(JSON.stringify({runId,utc:new Date().toISOString(),monitorError:e.message})+'\n')}).finally(()=>{if(!stopped)timer=setTimeout(schedule,2000)});}
 schedule();
 return async()=>{stopped=true;clearTimeout(timer);await pending;await output.close()};
}
