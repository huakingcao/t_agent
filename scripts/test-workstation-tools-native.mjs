import http from 'node:http';import fs from 'node:fs/promises';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator required');
let pending=false,fault=false;const decisions=[];
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:3134');res.setHeader('content-type','application/json');
 if(url.pathname==='/events'){res.end(JSON.stringify({decisions}));return;}
 if(url.pathname==='/fault'){fault=true;res.end('{}');return;}
 if(url.pathname==='/api/approvals'&&req.method==='GET'){
  pending=true;res.end(JSON.stringify([{id:'owned-approval',name:'owned_click',args:{target:'owned element'}}]));return;
 }
 const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString()||'{}');
 if(url.pathname==='/api/tools'){
  const value=body.name==='browser_tabs'?[{id:0,title:'Owned browser tab',url:'http://owned-fixture/'}]:{title:'Owned browser tab',url:'http://owned-fixture/',snapshot:'OWNED_BROWSER_SNAPSHOT'};
  res.end(JSON.stringify({content:[{type:'text',text:JSON.stringify(value)}]}));return;
 }
 if(url.pathname==='/api/approvals'&&req.method==='POST'){
  if(!pending||fault){res.statusCode=409;res.end(JSON.stringify({error:'审批已结束或不存在'}));return;}
  if(body.id!=='owned-approval'||typeof body.allow!=='boolean'){res.statusCode=400;res.end('{}');return;}
  decisions.push(body);pending=false;res.end('{}');return;
 }
 res.statusCode=404;res.end('{}');
});
await new Promise(resolve=>server.listen(3134,'127.0.0.1',resolve));const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb';
try{
 await run(adb,['-s','emulator-5556','reverse','tcp:3134','tcp:3134']);
 const result=await run(adb,['-s','emulator-5556','shell','am','instrument','-w','-r','-e','ownedToolsFixture','true','-e','class','com.tars.agent.mobile.WorkstationToolsTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:90000,maxBuffer:4*1024*1024});
 await fs.writeFile('.state/native-workstation-tools.log',result.stdout+result.stderr);
 if(!result.stdout.includes('OK (1 test)'))throw new Error('Workstation browser/approval gate failed; inspect owned log');
 console.log('Native selected-workstation browser reading, allow/reject and expired approval handling passed.');
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await run(adb,['-s','emulator-5556','reverse','--remove','tcp:3134']).catch(()=>{})}
