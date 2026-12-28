import net from 'node:net';
import {createCipheriv} from 'node:crypto';

const reverse=value=>{let output=0;for(let bit=0;bit<8;bit++)output=(output<<1)|((value>>bit)&1);return output};
/** Authenticate a separate shared, input-only RFB client to the product's loopback capture. */
export async function sendRfbText({port,password,text,current=()=>true}){
 if(!Number.isInteger(port)||port<1024||port>65535||typeof password!=='string'||password.length!==8||typeof text!=='string'||text.length<1||text.length>10000)throw new Error('Invalid system desktop input');
 const socket=net.connect(port,'127.0.0.1');let pending=Buffer.alloc(0),failed=null,reader=null;
 const notify=()=>{if(reader){const next=reader;reader=null;next()}};
 socket.on('data',chunk=>{pending=Buffer.concat([pending,chunk]);if(pending.length>1024*1024)socket.destroy(new Error('Unexpected RFB data'));notify()});
 socket.on('error',error=>{failed=error;notify()});socket.on('close',()=>{failed ||= new Error('Desktop connection closed');notify()});
 const timer=setTimeout(()=>socket.destroy(new Error('Desktop input timed out')),10000);timer.unref();
 async function read(length){while(pending.length<length){if(failed)throw failed;await new Promise(resolve=>{reader=resolve})}const data=pending.subarray(0,length);pending=pending.subarray(length);return data;}
 const write=data=>new Promise((resolve,reject)=>socket.write(data,error=>error?reject(error):resolve()));
 try{
  const protocol=(await read(12)).toString();if(!/^RFB 003\.00[78]\n$/.test(protocol))throw new Error('Unsupported system RFB protocol');
  await write(Buffer.from('RFB 003.008\n'));
  const count=(await read(1))[0];if(!count)throw new Error('Desktop authentication unavailable');const types=await read(count);if(!types.includes(2))throw new Error('Password-protected system capture required');await write(Buffer.from([2]));
  const challenge=await read(16);const key=Buffer.from(password,'latin1');for(let i=0;i<key.length;i++)key[i]=reverse(key[i]);
  const cipher=createCipheriv('des-ede3',Buffer.concat([key,key,key]),null);cipher.setAutoPadding(false);await write(Buffer.concat([cipher.update(challenge),cipher.final()]));
  if((await read(4)).readUInt32BE()!==0)throw new Error('Desktop input authentication failed');await write(Buffer.from([1]));
  const init=await read(24),length=init.readUInt32BE(20);if(length>65536)throw new Error('Desktop name too large');await read(length);
  for(const character of text){if(!current())throw new Error('Desktop lease changed');const point=character.codePointAt(0);const code=point===10?0xff0d:point===9?0xff09:point<=255?point:0x01000000|point;
   const events=Buffer.alloc(16);events[0]=4;events[1]=1;events.writeUInt32BE(code,4);events[8]=4;events.writeUInt32BE(code,12);await write(events);
  }
 }finally{clearTimeout(timer);socket.destroy()}
}
