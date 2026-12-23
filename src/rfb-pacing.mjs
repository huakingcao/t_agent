/** Pace view-only incremental framebuffer requests independently of round-trip latency.
 * The original RFB client messages are forwarded intact. No key/pointer messages are generated.
 * Continuous-update servers keep their own pacing; queued output suppresses extra requests.
 */
export class FramebufferPacer {
  constructor({clock=Date.now,interval=33}={}){this.clock=clock;this.interval=interval;this.request=null;this.nextAt=0;this.continuous=false;}
  observe(data){
    if(data.length!==10)return;
    if(data[0]===150){this.continuous=data[1]===1;return;}
    if(data[0]!==3||data[1]>1||!data.readUInt16BE(6)||!data.readUInt16BE(8))return;
    const first=!this.request;this.request=Buffer.from(data);this.request[1]=1;if(first)this.nextAt=this.clock()+this.interval;
  }
  tick(write,active=true,backlogged=false){
    if(!active){this.request=null;return false;}
    const now=this.clock();if(!this.request||this.continuous||backlogged||now<this.nextAt)return false;
    this.nextAt=now+this.interval;write(this.request);return true;
  }
}
