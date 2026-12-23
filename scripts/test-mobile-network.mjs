// Test-only loopback CONNECT proxy: verified TLS, optional external DERP peer, cellular shaping.
import http from 'node:http';import net from 'node:net';import {Transform} from 'node:stream';
import {connectSocks} from './test-socks-upstream.mjs';
const host='tars-system-product-name.tail83106a.ts.net',address=process.env.TARS_TEST_TAILNET_IP||'100.100.168.73',rate=Number(process.env.TARS_TEST_BYTES_PER_SECOND||262144),delay=Number(process.env.TARS_TEST_LATENCY_MS||180),socks=process.env.TARS_TEST_SOCKS_UPSTREAM;
class Cellular extends Transform{_transform(chunk,encoding,callback){setTimeout(()=>{this.push(chunk);callback();},Math.ceil(chunk.length/rate*1000));}}
const sockets=new Set(),server=http.createServer((req,res)=>{res.writeHead(405);res.end();});
server.on('connect',async(req,socket,head)=>{
 const port=req.url===host+':443'?443:req.url===host+':8443'?8443:0;if(!port){socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');return;}
 sockets.add(socket);let target;socket.on('error',()=>target?.destroy());socket.on('close',()=>{target?.destroy();sockets.delete(socket);sockets.delete(target);});
 try{
  if(socks){const upstream=new URL('socks://'+socks);target=await connectSocks(upstream.hostname,Number(upstream.port),address,port);}
  else target=await new Promise((resolve,reject)=>{const stream=net.connect(port,address);stream.once('connect',()=>{stream.off('error',reject);resolve(stream);});stream.once('error',reject);});
  if(socket.destroyed){target.destroy();return;}sockets.add(target);socket.setNoDelay(true);target.setNoDelay(true);target.on('error',()=>socket.destroy());target.on('close',()=>socket.destroy());
  setTimeout(()=>{if(socket.destroyed)return;socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)target.write(head);socket.pipe(new Cellular()).pipe(target);target.pipe(new Cellular()).pipe(socket);target.resume();},delay);
 }catch{socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');}
});
server.listen(3099,'127.0.0.1',()=>console.log(`Test cellular proxy: loopback3099, ${delay}ms handshake, ${rate} bytes/sec each direction; ${socks?'external SOCKS/DERP peer':'local tailnet'}.`));
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{for(const socket of sockets)socket.destroy();server.close(()=>process.exit());});
