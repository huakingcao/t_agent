// Test infrastructure only: bounded SOCKS5 no-auth IPv4 tunnel.
import net from 'node:net';
export function connectSocks(host,port,address,targetPort,timeout=15000){
 return new Promise((resolve,reject)=>{
  const octets=address.split('.').map(Number);
  if(octets.length!==4||octets.some(n=>!Number.isInteger(n)||n<0||n>255)){reject(new Error('Require IPv4 target'));return;}
  const socket=net.connect(port,host);let buffer=Buffer.alloc(0),stage=0,done=false;
  const timer=setTimeout(()=>fail(new Error('SOCKS upstream timeout')),timeout);
  const fail=error=>{if(done)return;done=true;clearTimeout(timer);socket.destroy();reject(error);};
  const read=chunk=>{
   buffer=Buffer.concat([buffer,chunk]);if(buffer.length>65536){fail(new Error('SOCKS response too large'));return;}
   if(stage===0){if(buffer.length<2)return;if(buffer[0]!==5||buffer[1]!==0){fail(new Error('SOCKS authentication rejected'));return;}buffer=buffer.subarray(2);stage=1;socket.write(Buffer.from([5,1,0,1,...octets,targetPort>>8,targetPort&255]));}
   if(stage===1){if(buffer.length<5)return;const size=buffer[3]===1?10:buffer[3]===4?22:buffer[3]===3?7+buffer[4]:0;if(!size||buffer[0]!==5||buffer[1]!==0||buffer[2]!==0){fail(new Error('SOCKS CONNECT rejected'));return;}if(buffer.length<size)return;const rest=buffer.subarray(size);done=true;clearTimeout(timer);socket.pause();socket.off('data',read);socket.off('error',fail);socket.off('end',ended);if(rest.length)socket.unshift(rest);resolve(socket);}
  };
  const ended=()=>fail(new Error('SOCKS upstream ended during handshake'));
  socket.once('connect',()=>socket.write(Buffer.from([5,1,0])));socket.on('data',read);socket.on('error',fail);socket.once('end',ended);
 });
}
