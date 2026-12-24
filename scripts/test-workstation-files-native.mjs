import http from 'node:http';import fs from 'node:fs/promises';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator required');
const png=await fs.readFile('tests/fixtures/remote-preview.png');
const pdf=await fs.readFile('tests/fixtures/android-smoke.pdf');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:3133');
 if(url.pathname==='/api/files'){
  const folder=url.searchParams.get('path')||'/owned';
  const names=folder==='/owned/folder'?['inside.txt']:['sample.txt','sample.png','sample.pdf','bad.png','folder'];
  res.setHeader('content-type','application/json');res.end(JSON.stringify(names.map(name=>({name,path:folder+'/'+name,directory:name==='folder'}))));
 }else if(url.pathname==='/api/preview'){
  const file=url.searchParams.get('path');res.end(file.endsWith('bad.png')?'broken-image':file.endsWith('.png')?png:file.endsWith('.pdf')?pdf:'WORKSTATION_FILE_ONLY');
 }else{res.statusCode=404;res.end('{}')}
});
await new Promise(resolve=>server.listen(3133,'127.0.0.1',resolve));
const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb';
try{
 await run(adb,['-s','emulator-5556','reverse','tcp:3133','tcp:3133']);
 const result=await run(adb,['-s','emulator-5556','shell','am','instrument','-w','-r','-e','ownedFilesFixture','true','-e','class','com.tars.agent.mobile.WorkstationFilesTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:90000,maxBuffer:4*1024*1024});
 await fs.writeFile('.state/native-workstation-files.log',result.stdout+result.stderr);
 if(!result.stdout.includes('OK (1 test)'))throw new Error('Workstation file preview gate failed; inspect owned log');
 console.log('Native workstation text/image/PDF preview, actual Android document export and cancellation, damaged file rejection and directory navigation passed.');
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await run(adb,['-s','emulator-5556','reverse','--remove','tcp:3133']).catch(()=>{})}
