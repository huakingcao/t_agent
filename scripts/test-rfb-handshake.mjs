import http from 'node:http';
import {WebSocketServer} from 'ws';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator fixture required');
const events={premature:0,authenticated:false,geometry:false};
const server=http.createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(events));});
const sockets=new WebSocketServer({server});
sockets.on('connection',socket=>{
 let stage=0;
 const timer=setTimeout(()=>{stage=1;socket.send(Buffer.from('RFB 003.008\n'));},6500);
 socket.on('close',()=>clearTimeout(timer));
 socket.on('message',(data,binary)=>{
  if(!binary)return;
  if(stage===0){events.premature++;socket.close();return;}
  if(stage===1){if(data.toString()!=='RFB 003.008\n'){socket.close();return;}stage=2;socket.send(Buffer.from([1,2]));}
  else if(stage===2){if(data.length!==1||data[0]!==2){socket.close();return;}stage=3;socket.send(Buffer.alloc(16,17));}
  else if(stage===3){if(data.length!==16){socket.close();return;}stage=4;socket.send(Buffer.alloc(4));}
  else if(stage===4){if(data.length!==1){socket.close();return;}stage=5;events.authenticated=true;
   const init=Buffer.alloc(24);init.writeUInt16BE(640,0);init.writeUInt16BE(480,2);socket.send(init);
  }else if(data[0]===3){events.geometry=true;
   const frame=Buffer.alloc(18);frame.writeUInt16BE(1,2);frame.writeUInt16BE(1,8);frame.writeUInt16BE(1,10);frame[16]=255;socket.send(frame);
  }
 });
});
await new Promise(resolve=>server.listen(3132,'127.0.0.1',resolve));
const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb';
try{
 await run(adb,['-s','emulator-5556','reverse','tcp:3132','tcp:3132']);
 const result=await run(adb,['-s','emulator-5556','shell','am','instrument','-w','-r','-e','ownedSlowRfb','true','-e','class','com.tars.agent.mobile.RfbHandshakeTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:45000});
 await fs.writeFile('.state/rfb-delayed-handshake.log',result.stdout+result.stderr);
 if(!result.stdout.includes('OK (1 test)')||events.premature||!events.geometry)throw new Error('Delayed RFB handshake gate failed; inspect owned fixture log');
 console.log('Delayed RFB handshake passed with no pre-authentication geometry input.');
}finally{
 for(const socket of sockets.clients)socket.terminate();
 await new Promise(resolve=>sockets.close(resolve));await new Promise(resolve=>server.close(resolve));
 await run(adb,['-s','emulator-5556','reverse','--remove','tcp:3132']).catch(()=>{});
}
