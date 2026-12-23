import {Transform} from 'node:stream';

// Pipelined propagation and bandwidth shaping must preserve TCP byte order.
// One head-of-queue timer prevents small packet timers from overtaking each
// other when the event loop is delayed. A bounded queue provides backpressure.
export class NetworkLink extends Transform {
  constructor({rate=262144,latency=80,maxQueueBytes=1048576,clock=Date.now,schedule=setTimeout,cancel=clearTimeout}={}){
    super();this.rate=rate;this.latency=latency;this.limit=maxQueueBytes;this.clock=clock;this.schedule=schedule;this.cancel=cancel;
    this.queue=[];this.queuedBytes=0;this.nextAt=0;this.timer=null;this.waitingWrite=null;this.waitingFlush=null;
  }
  _transform(data,encoding,callback){
    this.nextAt=Math.max(this.clock(),this.nextAt)+data.length/this.rate*1000;
    this.queue.push({data,at:this.nextAt+this.latency});this.queuedBytes+=data.length;
    this._schedule();if(this.queuedBytes>=this.limit)this.waitingWrite=callback;else callback();
  }
  _schedule(){if(this.timer!==null||!this.queue.length||this.destroyed)return;this.timer=this.schedule(()=>{this.timer=null;this._drain();},Math.max(1,Math.ceil(this.queue[0].at-this.clock())));}
  _drain(){
    if(this.destroyed)return;
    while(this.queue.length&&this.queue[0].at<=this.clock()){const item=this.queue.shift();this.queuedBytes-=item.data.length;this.push(item.data);}
    this._schedule();
    if(this.waitingWrite&&this.queuedBytes<this.limit){const callback=this.waitingWrite;this.waitingWrite=null;callback();}
    if(!this.queue.length&&this.waitingFlush){const callback=this.waitingFlush;this.waitingFlush=null;callback();}
  }
  _flush(callback){if(this.queue.length)this.waitingFlush=callback;else callback();}
  _destroy(error,callback){if(this.timer!==null)this.cancel(this.timer);this.timer=null;this.queue=[];this.queuedBytes=0;this.waitingWrite?.(error);this.waitingWrite=null;this.waitingFlush?.(error);this.waitingFlush=null;callback(error);}
}
