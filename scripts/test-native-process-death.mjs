import fs from 'node:fs/promises';import path from 'node:path';import {execFileSync} from 'node:child_process';import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Require isolated fixture');
const config=await loadConfig(),adb=path.join(process.env.ANDROID_HOME||'/home/tars/Android/Sdk','platform-tools','adb'),device='emulator-5556';
const run=args=>execFileSync(adb,['-s',device,...args],{encoding:'utf8',timeout:120000});const response=await fetch('http://127.0.0.1:3097/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:config.token})});if(!response.ok)throw new Error('Pairing failed');const cookie=response.headers.get('set-cookie').split(';')[0];
const invoke=method=>run(['shell','am','instrument','-w','-e','class','com.tars.agentremote.NativeProcessDeathTest#'+method,'-e','pairCookie',cookie,'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);const results=[];
for(const [prepare,verify] of [['prepare','verify'],['preparePending','verifyPending']]){
 const first=invoke(prepare);if(!first.includes('OK (1 test)'))throw new Error(first);
 const a=run(['shell','run-as','com.tars.agentremote','cat','files/native-prepared-pid.txt']);
 run(['shell','am','force-stop','com.tars.agentremote']);
 const second=invoke(verify);if(!second.includes('OK (1 test)'))throw new Error(second);
 const b=run(['shell','run-as','com.tars.agentremote','cat','files/native-verified-pid.txt']);
 if(a===b)throw new Error('Process did not change');results.push(first,second);
}
await fs.writeFile('.state/candidate-results/native-process-death.txt',results.join('\n'));
console.log('Native process death preserved encrypted pairing, draft and pending request; pending task remained blocked without automatic resubmission.');
