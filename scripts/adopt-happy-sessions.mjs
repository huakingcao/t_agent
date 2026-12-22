import fs from 'node:fs/promises';
import path from 'node:path';
import {loadConfig,ROOT} from '../src/config.mjs';
import {Files} from '../src/files.mjs';
import {HappyBridge} from '../src/happy.mjs';
const config=await loadConfig(),happy=new HappyBridge(config,new Files(config));
let ready=false;for(let i=0;i<100;i++){try{await happy.daemon('/status');ready=true;break;}catch{await new Promise(resolve=>setTimeout(resolve,200));}}
if(!ready)throw new Error('Happy daemon control endpoint not ready');
const saved=JSON.parse(await fs.readFile(path.join(config.happyHome,'sessions.json'),'utf8').catch(e=>{if(e.code==='ENOENT')return '{"sessions":{}}';throw e;}));
let count=0;
for(const[id,s]of Object.entries(saved.sessions||{})){
  const pid=s.metadata?.hostPid;if(!Number.isSafeInteger(pid)||pid<1)continue;
  try{process.kill(pid,0);const command=await fs.readFile(`/proc/${pid}/cmdline`,'utf8');if(!command.includes(ROOT+'/runtime/happy/'))continue;}catch{continue;}
  await happy.daemon('/session-started',{sessionId:id,metadata:s.metadata,encryption:{encryptionKey:s.encryptionKey,encryptionVariant:s.encryptionVariant,seq:s.seq||0,metadataVersion:s.metadataVersion||0,agentStateVersion:s.agentStateVersion||0}});count++;
}
console.log(`Retained ${count} existing Happy session processes; none restarted.`);
