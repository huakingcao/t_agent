import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';

if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Native acceptance requires the owned desktop and emulator');
const root=process.cwd(),directory=path.join(root,'.state/native-client-suite',randomUUID());
await fs.mkdir(directory,{recursive:true});
const report={startedAt:new Date().toISOString(),passed:false,steps:[],
 scope:'Current native client regression; signed online artifact, embedded desktop VPN, platform install and CI remain independent delivery gates'};
async function run(script,environment={}){
 const name=script+Object.entries(environment).map(([key,value])=>'_'+key+'='+value).join('');
 const log=path.join(directory,name+'.log');
 const file=await fs.open(log,'wx',0o600);
 const result={script,environment,passed:false,log:path.basename(log)};report.steps.push(result);
 console.log('Native acceptance:',name);
 try{
  const code=await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,['scripts/'+script+'.mjs'],{cwd:root,env:{...process.env,...environment},stdio:['ignore',file.fd,file.fd]});
   child.once('error',reject);child.once('exit',(code,signal)=>resolve(signal?'signal '+signal:code));
  });
  result.exitCode=code;result.passed=code===0;
  if(!result.passed)throw new Error('Native acceptance failed: '+name+'; evidence: '+log);
 }finally{await file.close();await fs.writeFile(path.join(directory,'report.json'),JSON.stringify(report,null,2)+'\n');}
}
try{
 for(const script of ['test-native-client-core','test-new-client-interactions','test-native-workstation-navigation',
  'test-host-switch-panels','test-rfb-handshake','test-native-workstation-recovery',
  'test-real-workstation-files-native','test-real-workstation-tools-native','test-new-client-process-death'])await run(script);
 for(const suite of ['entry','desktop'])await run('test-new-client-layout',{TARS_LAYOUT_SUITE:suite});
 for(const fault of ['fingerprint','renderer','stalled-renderer','terminated-renderer'])await run('test-product-native-video',{TARS_TEST_MEDIA_FAULT:fault});
 await run('test-product-native-video',{TARS_TEST_QUALITY_GATE:'true',TARS_TEST_QUALITY_ONLY:'true'});
 await run('test-product-native-video',{TARS_TEST_SUSTAINED_MS:'600000'});
 await run('test-new-client-workstation');
 report.passed=true;report.finishedAt=new Date().toISOString();
}finally{await fs.writeFile(path.join(directory,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log('Native client regression passed. This is not final signed/platform/network delivery approval.');
