import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createApp} from '../src/server.mjs';
import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned test environment required');
const root=process.cwd(),config=await loadConfig(),state=await fs.mkdtemp(path.join(root,'.state/real-tools-'));
const token=randomBytes(32).toString('hex'),run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb';
const command=args=>run(adb,['-s','emulator-5556',...args],{timeout:120000,maxBuffer:4*1024*1024});
const fixture=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><title>Owned production browser</title><h1>OWNED_PRODUCTION_BROWSER</h1><label>Owned value<input value="unchanged"></label>')});
let app,approved=false,rejected=false,approvalFlow;const credential=path.join(state,'credentials.json'),external='/sdcard/Android/data/com.tars.agentremote/files/owned-real-tools.json';
try{
 await new Promise(resolve=>fixture.listen(3135,'127.0.0.1',resolve));
 app=await createApp({...config,state,roots:[state],token,host:'127.0.0.1',port:3134,desktopDisplay:null,browserCdpUrl:null});
 await new Promise(resolve=>app.server.listen(3134,'127.0.0.1',resolve));
 const opened=await app.tools.call('browser_open',{url:'http://127.0.0.1:3135/'}),page=await app.browser.page(opened.tab);
 approvalFlow=(async()=>{
  await app.tools.call('browser_fill',{tab:opened.tab,label:'Owned value',value:'approved-native-value'});approved=true;
  if(await page.getByLabel('Owned value').inputValue()!=='approved-native-value')throw new Error('Approval did not change actual browser');
  try{await app.tools.call('browser_fill',{tab:opened.tab,label:'Owned value',value:'MUST_NOT_WRITE'});throw new Error('Rejected browser tool executed')}
  catch(error){if(error.message!=='用户拒绝此操作')throw error;rejected=true}
 })();
 approvalFlow.catch(()=>{});
 await fs.writeFile(credential,JSON.stringify({token}),{mode:0o600});await command(['push',credential,external]);await fs.rm(credential);
 await command(['reverse','tcp:3134','tcp:3134']);
 const output=await command(['shell','am','instrument','-w','-r','-e','ownedRealTools','true','-e','class','com.tars.agent.mobile.RealWorkstationToolsTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
 await fs.writeFile(path.join(root,'.state/real-native-tools.log'),output.stdout+output.stderr);
 if(!output.stdout.includes('OK (1 test)'))throw new Error('Real production browser approval UI failed; inspect owned log');
 await approvalFlow;
 if(!approved||!rejected||await page.getByLabel('Owned value').inputValue()!=='approved-native-value')throw new Error('Production browser side effects did not match native decisions');
 console.log('Native Android read actual production browser snapshot; explicit approval changed actual owned DOM input and rejection preserved it, through production authentication/routes/tools. No user browser or desktop accessed.');
}finally{
 await command(['shell','rm','-f',external]).catch(()=>{});await command(['reverse','--remove','tcp:3134']).catch(()=>{});
 await app?.close();await approvalFlow?.catch(()=>{});fixture.closeAllConnections();await new Promise(resolve=>fixture.close(resolve));await fs.rm(state,{recursive:true,force:true});
}
