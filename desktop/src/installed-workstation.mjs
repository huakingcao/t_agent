import {WorkstationHost} from './workstation.mjs';

/** UI attaches to the existing user-session owner; closing this client never owns daemon lifetime. */
export class InstalledWorkstationClient {
 constructor(options){this.host=new WorkstationHost(options);this.managedExternally=true;}
 async control(route,body){
  if(!['status','restart','workstation/start','workstation/stop','workstation/configure'].includes(route))throw new Error('Unsupported installed service operation');
  await this.host.prepare();
  const text=body===undefined?undefined:JSON.stringify(body);if(text&&Buffer.byteLength(text)>16384)throw new Error('Service operation exceeds limit');
  const response=await fetch('http://127.0.0.1:3190/control/api/'+route,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+this.host.pairingKey(),...text?{'Content-Type':'application/json'}:{}},body:text,signal:AbortSignal.timeout(25000)});
  const reader=response.body.getReader();const chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536)throw new Error('Service response exceeds limit');chunks.push(Buffer.from(value))}}catch(error){await reader.cancel().catch(()=>{});throw error}finally{reader.releaseLock()}
  const result=JSON.parse(Buffer.concat(chunks).toString());if(!response.ok)throw new Error(result.error||'工作服务操作失败');return result;
 }
 start(){return this.control('workstation/start',{})}
 stop(){return this.control('workstation/stop',{})}
 async restart(){const {randomUUID}=await import('node:crypto');return this.control('restart',{requestId:randomUUID(),reason:'manual'})}
 async status(){const result=await this.control('status');return {...this.host.publicConfig(),...result,phase:result.ok?'running':result.paused?'stopped':'disconnected',managedExternally:true}}
 async configure(values){const result=await this.control('workstation/configure',values);this.host.preparing=null;return result}
 async pairingKey(){await this.host.prepare();return this.host.pairingKey()}
 async request(...args){await this.host.prepare();return this.host.request(...args)}
 createTask(...args){return this.host.createTask(...args)}
 receiptTask(...args){return this.host.receiptTask(...args)}
}
