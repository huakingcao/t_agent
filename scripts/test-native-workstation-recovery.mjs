import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ServiceManager,createController} from '../src/service-control.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator required');
const state=await fs.mkdtemp(path.resolve('.state/native-recovery-'));
const token=randomBytes(32).toString('hex'),run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb';
const command=args=>run(adb,['-s','emulator-5556',...args],{timeout:120000,maxBuffer:4*1024*1024});
let restarts=0,dropNext=false,unhealthy=false,paused=false;
const cookie=randomBytes(32).toString('hex');
await fs.writeFile(path.join(state,'browser-sessions.json'),JSON.stringify([[createHash('sha256').update(cookie).digest('hex'),Date.now()+600000]]));
const manager=new ServiceManager(state,{probe:async()=>({ok:restarts>0&&!unhealthy,paused}),restart:async()=>{restarts++;unhealthy=false},cooldown:1,maxHourly:3});
await manager.init();
const controller=createController({token,state,manager});
const proxy=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname==='/api/login'){const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks));if(body.token!==token){res.writeHead(401);res.end('{}');return};res.setHeader('Set-Cookie','happy_core='+cookie+'; HttpOnly; SameSite=Strict');res.end('{}');return}
 if(url.pathname==='/api/status'){res.destroy();return}
 if(url.pathname==='/__test/unhealthy'){unhealthy=true;paused=false;res.end('{}');return}
 if(url.pathname==='/__test/paused'){unhealthy=true;paused=true;res.end('{}');return}
 if(url.pathname==='/__test/drop-next'){dropNext=true;res.end('{}');return}
 if(url.pathname==='/__test/restore'){dropNext=false;res.end('{}');return}
 if(url.pathname==='/__test/count'){res.end(JSON.stringify({restarts}));return}
 const chunks=[];for await(const chunk of req)chunks.push(chunk);
 const upstream=await fetch('http://127.0.0.1:3137'+req.url,{method:req.method,headers:{Cookie:req.headers.cookie||'',Authorization:req.headers.authorization||'',...req.method==='POST'?{'Content-Type':'application/json'}:{}},...req.method==='POST'?{body:Buffer.concat(chunks)}:{}});
 const body=await upstream.text();
 if(req.url==='/control/api/restart'&&dropNext){res.destroy();return}
 res.writeHead(upstream.status,{'Content-Type':'application/json'});res.end(body);
});
const external='/sdcard/Android/data/com.tars.agentremote/files/native-recovery-credentials.json',file=path.join(state,'credentials.json');
try{
 await new Promise(resolve=>controller.listen(3137,'127.0.0.1',resolve));await new Promise(resolve=>proxy.listen(3136,'127.0.0.1',resolve));
 await command(['reverse','tcp:3136','tcp:3136']);await fs.writeFile(file,JSON.stringify({token}),{mode:0o600});await command(['push',file,external]);await fs.unlink(file);
 const result=await command(['shell','am','instrument','-w','-r','-e','ownedRecoveryFixture','true','-e','class','com.tars.agent.mobile.WorkstationRecoveryTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
 await fs.writeFile('.state/native-workstation-recovery.log',result.stdout+result.stderr);
 if(!result.stdout.includes('OK (1 test)'))throw new Error('Native recovery gate failed; inspect private evidence');
 if(restarts!==3)throw new Error('Manual confirmation/lost response executed an unexpected restart count');
 console.log('Native recovery confirmed manually, authenticated with production controller, retained/reused a lost-response request ID without duplicate restart, rejected wrong credentials, and restarted only an explicitly unhealthy unpaused service after three real connection failures.');
}finally{
 await command(['shell','rm','-f',external]).catch(()=>{});await command(['reverse','--remove','tcp:3136']).catch(()=>{});
 proxy.closeAllConnections();controller.closeAllConnections();await Promise.all([new Promise(resolve=>proxy.close(resolve)),new Promise(resolve=>controller.close(resolve))]);await fs.rm(state,{recursive:true,force:true});
}
