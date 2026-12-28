// Acceptance-only RFB keyboard/pointer client. Product clients use their own decoder.
import WebSocket from 'ws';
import {createCipheriv} from 'node:crypto';
export class OwnedRfbClient {
 constructor({base,token,lease,password}){
  const url=new URL(base);
  if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||url.hostname!=='127.0.0.1'||!['3148','3149','3106'].includes(url.port))throw Error('Explicit owned loopback gateway required');
  Object.assign(this,{base,token,lease,password});this.pending=Buffer.alloc(0);this.pressed=new Set();
 }
 async connect(){
  this.socket=new WebSocket(this.base.replace('http:','ws:')+'/api/remote/socket?lease='+encodeURIComponent(this.lease),{headers:{Authorization:'Bearer '+this.token,Origin:this.base}});
  const fail=error=>{this.failure=error;this.notify?.()};
  this.socket.on('message',data=>{this.pending=Buffer.concat([this.pending,data]);if(this.pending.length>64*1024*1024)return fail(Error('Owned framebuffer overflow'));this.notify?.()});
  this.socket.on('error',fail);this.socket.on('close',()=>fail(Error('Owned RFB closed')));
  this.timeout=setTimeout(()=>this.socket.terminate(),45000);
  const protocol=(await this.read(12)).toString();if(!/^RFB 003\.00[78]\n$/.test(protocol))throw Error('Unexpected owned RFB protocol');
  this.socket.send(Buffer.from('RFB 003.008\n'));const count=(await this.read(1))[0],types=await this.read(count);if(!types.includes(2))throw Error('Owned RFB must authenticate');this.socket.send(Buffer.from([2]));
  const challenge=await this.read(16),key=Buffer.from(this.password,'latin1');
  for(let i=0;i<key.length;i++){let value=0;for(let b=0;b<8;b++)value=(value<<1)|((key[i]>>b)&1);key[i]=value}
  const cipher=createCipheriv('des-ede3',Buffer.concat([key,key,key]),null);cipher.setAutoPadding(false);this.socket.send(Buffer.concat([cipher.update(challenge),cipher.final()]));
  if((await this.read(4)).readUInt32BE())throw Error('Owned RFB authentication failed');this.socket.send(Buffer.from([1]));
  const init=await this.read(24);this.width=init.readUInt16BE();this.height=init.readUInt16BE(2);await this.read(init.readUInt32BE(20));
  const format=Buffer.alloc(20);format[4]=32;format[5]=24;format[7]=1;format.writeUInt16BE(255,8);format.writeUInt16BE(255,10);format.writeUInt16BE(255,12);format[14]=16;format[15]=8;this.socket.send(format);
  this.socket.send(Buffer.from([2,0,0,1,0,0,0,0]));return this;
 }
 async read(n){while(this.pending.length<n){if(this.failure)throw this.failure;await new Promise(r=>this.notify=r)}const data=this.pending.subarray(0,n);this.pending=this.pending.subarray(n);return data}
 key(code,down){if(down)this.pressed.add(code);else this.pressed.delete(code);const data=Buffer.alloc(8);data[0]=4;data[1]=down?1:0;data.writeUInt32BE(code,4);this.socket.send(data)}
 chord(modifiers,code){try{modifiers.forEach(k=>this.key(k,true));this.key(code,true);this.key(code,false)}finally{modifiers.toReversed().forEach(k=>this.key(k,false))}}
 pointer(x,y,mask){const data=Buffer.alloc(6);data[0]=5;data[1]=mask;data.writeUInt16BE(x,2);data.writeUInt16BE(y,4);this.socket.send(data)}
 async frame(){
  const request=Buffer.alloc(10);request[0]=3;request.writeUInt16BE(this.width,6);request.writeUInt16BE(this.height,8);this.socket.send(request);
  const pixels=Buffer.alloc(this.width*this.height*4);let rectangles=0;
  while(!rectangles){const type=(await this.read(1))[0];if(type===2)continue;if(type!==0)throw Error('Unexpected framebuffer message '+type);const header=await this.read(3),count=header.readUInt16BE(1);
   for(let i=0;i<count;i++){const rectangle=await this.read(12),x=rectangle.readUInt16BE(),y=rectangle.readUInt16BE(2),w=rectangle.readUInt16BE(4),h=rectangle.readUInt16BE(6);if(rectangle.readInt32BE(8)!==0||x+w>this.width||y+h>this.height)throw Error('Unexpected owned raw rectangle');const raw=await this.read(w*h*4);for(let row=0;row<h;row++)raw.copy(pixels,((y+row)*this.width+x)*4,row*w*4,(row+1)*w*4);rectangles++}
  }return {width:this.width,height:this.height,pixels};
 }
 close(){clearTimeout(this.timeout);if(this.socket?.readyState===WebSocket.OPEN){for(const code of this.pressed)this.key(code,false);this.socket.close()}else this.socket?.terminate()}
}
