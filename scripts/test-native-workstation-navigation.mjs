import http from 'node:http';
import fs from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator required');
const servers=[];let wrongThreads=0;
for(const [index,name] of ['A','B'].entries()){
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');res.setHeader('Content-Type','application/json');
  const thread={id:'owned-navigation-'+name,title:'OWNED_NAVIGATION_'+name,kind:'codex',hostId:'local',cwd:'/owned/'+name};
  if(url.pathname==='/__test/version'){server.historyVersion=Number(url.searchParams.get('value'));res.end('{}');return}
  if(url.pathname==='/__test/stats'){res.end(JSON.stringify({historyReads:server.historyReads||0}));return}
  if(url.pathname==='/api/status'){res.end(JSON.stringify({codexApp:{connected:true}}));return}
  if(url.pathname==='/api/codex/threads'){res.end(JSON.stringify({threads:[thread]}));return}
  if(url.pathname.startsWith('/api/codex/thread/')){
   if(url.pathname.split('/').at(-1)!==thread.id){wrongThreads++;res.writeHead(404);res.end('{"error":"wrong computer thread"}');return}
   server.historyReads=(server.historyReads||0)+1;
   const older=url.searchParams.has('cursor');
   const suffix=older?'_OLDER':server.historyVersion?'_LIVE_'+server.historyVersion:'';
   res.end(JSON.stringify({thread,page:{nextCursor:older?null:'owned-older-'+name},turns:[{status:'completed',items:[{type:'agentMessage',text:'OWNED_HISTORY_'+name+suffix}]}]}));return;
  }
  res.writeHead(404);res.end('{}');
 });await new Promise(resolve=>server.listen(3146+index,'127.0.0.1',resolve));servers.push(server);
}
const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb';
const command=args=>run(adb,['-s','emulator-5556',...args],{timeout:120000,maxBuffer:4*1024*1024});
try{
 for(const port of [3146,3147])await command(['reverse','tcp:'+port,'tcp:'+port]);
 const result=await command(['shell','am','instrument','-w','-r','-e','ownedNavigationFixture','true','-e','class','com.tars.agent.mobile.WorkstationNavigationTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
 await fs.writeFile('.state/native-workstation-navigation.log',result.stdout+result.stderr);
 if(!result.stdout.includes('OK (1 test)')||wrongThreads!==0)throw new Error('Cross-computer history navigation failed; inspect private evidence');
 console.log('History A -> settings address B -> history B -> selected device removal: no old history controls, cross-host thread request or copied draft/pending request.');
}finally{
 for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 for(const port of [3146,3147])await command(['reverse','--remove','tcp:'+port]).catch(()=>{});
}
