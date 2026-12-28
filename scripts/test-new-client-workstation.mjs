import fs from 'node:fs/promises';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator required');
if(process.env.TARS_AUTHORIZED_TEMPORARY_NODE!=='tars-agent-acceptance-android')throw new Error('Real workstation VPN acceptance awaits authorization of the temporary Android node; independent native checks do not grant network access');
const config=await loadConfig(),run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb';
const file=config.state+'/native-workstation-credentials.json',external='/sdcard/Android/data/com.tars.agentremote/files/native-workstation-credentials.json';
const existing=JSON.parse(await fs.readFile(config.state+'/new-client-workstation-marker.json')).result.threadId;
try{
 await fs.writeFile(file,JSON.stringify({endpoint:'https://tars-system-product-name.tail83106a.ts.net/',token:config.token,directory:config.roots[0],marker:'NEW_NATIVE_PHONE_TASK_OK',existingThread:existing}),{mode:0o600});
 await run(adb,['-s','emulator-5556','push',file,external]);await fs.unlink(file);
 const result=await run(adb,['-s','emulator-5556','shell','am','instrument','-w','-r','-e','ownedMarkerTask','true','-e','class','com.tars.agent.mobile.NativeWorkstationRoundtripTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:240000,maxBuffer:4*1024*1024});
 await fs.writeFile(config.state+'/native-real-workstation-roundtrip.log',result.stdout+result.stderr);
 const created=await run(adb,['-s','emulator-5556','shell',...process.env.TARS_TEST_OPTIMIZED_NATIVE==='true'?['su','0','cat','/data/user/0/com.tars.agentremote/files/native-workstation-created.json']:['run-as','com.tars.agentremote','cat','files/native-workstation-created.json']]).catch(()=>null);
 if(created)await fs.writeFile(config.state+'/native-workstation-created.json',created.stdout,{mode:0o600});
 if(!result.stdout.includes('OK (1 test)'))throw new Error('Native real workstation roundtrip failed; inspect owned log');
 console.log('Native UI created and read a real original-Codex marker task using workstation models over HTTPS.');
}finally{await fs.unlink(file).catch(()=>{});await run(adb,['-s','emulator-5556','shell','rm','-f',external]).catch(()=>{})}
