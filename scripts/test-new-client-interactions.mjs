import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned desktop required');
const config=await loadConfig(),run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5556';
const metadata=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json')));
if(metadata.display!==':98')throw new Error('Wrong desktop');process.kill(metadata.pid,0);
const identity=await fetch('http://127.0.0.1:3101/__test/identity').then(r=>r.json());
if(identity.isolatedPid!==metadata.pid||identity.state!==metadata.state||identity.display!==metadata.display)throw new Error('Native fixture is bound to an older isolated desktop; restart that owned fixture before testing input');
const file=path.join(config.state,'desktop-interaction-credentials.json'),external='/sdcard/Android/data/com.tars.agentremote/files/desktop-interaction-credentials.json';
const evidence=path.join(config.state,'native-interactions',randomUUID());
await fs.mkdir(evidence,{recursive:true,mode:0o700});
try {
 await run(adb,['-s',device,'reverse','tcp:3101','tcp:3101']);
 for(const name of ['DesktopInteractionTest','RemoteTaskInteractionTest']){
  await fs.writeFile(file,JSON.stringify({endpoint:'http://127.0.0.1:3101/',token:config.token}),{mode:0o600});
  await run(adb,['-s',device,'push',file,external]);await fs.unlink(file);
  const result=await run(adb,['-s',device,'shell','am','instrument','-w','-r','-e','ownedDesktopFixture',':98','-e','class','com.tars.agent.mobile.'+name,
   'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner'],{timeout:90000,maxBuffer:3*1024*1024});
  await fs.writeFile(path.join(config.state,'new-'+name+'.log'),result.stdout+result.stderr);
  await fs.writeFile(path.join(evidence,name+'.log'),result.stdout+result.stderr,{mode:0o600});
  if(!result.stdout.includes('OK (1 test)'))throw new Error(name+' failed; inspect private acceptance log '+evidence);
 }
 console.log('Actual isolated desktop interaction and structured remote task UI regressions passed.');
}finally{await fs.unlink(file).catch(()=>{});await run(adb,['-s',device,'shell','rm','-f',external]).catch(()=>{})}
