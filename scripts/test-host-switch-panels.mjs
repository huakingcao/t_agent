import http from 'node:http';import fs from 'node:fs/promises';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator required');
const servers=[],timers=new Set();let approvals=0;
for(const [index,name] of ['A','B'].entries()){
 const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');res.setHeader('Content-Type','application/json');
  if(url.pathname==='/api/files'){res.end(JSON.stringify([{name:name+'.txt',path:'/owned/'+name+'.txt',directory:false}]));return}
  if(url.pathname==='/api/preview'){
   const send=()=>{if(!res.destroyed)res.end(name+'_PRIVATE_FILE')};
   if(name==='A'){const timer=setTimeout(()=>{timers.delete(timer);send()},2000);timers.add(timer)}else send();return;
  }
  if(url.pathname==='/api/approvals'){if(req.method==='POST')approvals++;res.end(JSON.stringify([{name:name+'_PENDING',id:name+'-id',args:{target:name}}]));return}
  if(url.pathname==='/api/tools'){res.end(JSON.stringify({content:[{type:'text',text:JSON.stringify([{id:0,title:name+'_BROWSER',url:'http://owned.example/'}])}]}));return}
  res.statusCode=404;res.end('{}');
 });await new Promise(resolve=>server.listen(3144+index,'127.0.0.1',resolve));servers.push(server);
}
const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb',command=args=>run(adb,['-s','emulator-5556',...args],{timeout:90000,maxBuffer:4*1024*1024});
try{
 for(const port of [3144,3145])await command(['reverse','tcp:'+port,'tcp:'+port]);
 const result=await command(['shell','am','instrument','-w','-r','-e','ownedHostSwitch','true','-e','class','com.tars.agent.mobile.HostSwitchPanelsTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
 await fs.writeFile('.state/host-switch-panels.log',result.stdout+result.stderr);
 if(!result.stdout.includes('OK (1 test)')||approvals!==0)throw new Error('Cross-host panel isolation failed; inspect owned log');
 console.log('Two independent HTTP hosts: delayed prior preview cannot overwrite current host, browser tabs/approvals reset on switch, no stale approval dispatched.');
}finally{
 for(const timer of timers)clearTimeout(timer);for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 for(const port of [3144,3145])await command(['reverse','--remove','tcp:'+port]).catch(()=>{});
}
