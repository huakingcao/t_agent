import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createApp} from '../src/server.mjs';
import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator required');
const root=process.cwd(),config=await loadConfig(),state=await fs.mkdtemp(path.join(root,'.state/real-files-')),directory=await fs.mkdtemp(path.join(os.tmpdir(),'tars-owned-files-'));
const token=randomBytes(32).toString('hex'),run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb';
const command=args=>run(adb,['-s','emulator-5556',...args],{timeout:120000,maxBuffer:4*1024*1024});
const credential=path.join(state,'credential.json'),external='/sdcard/Android/data/com.tars.agentremote/files/owned-real-files.json';let app;
try{
 await fs.mkdir(path.join(directory,'folder'));await fs.writeFile(path.join(directory,'sample.txt'),'WORKSTATION_FILE_ONLY');await fs.writeFile(path.join(directory,'folder/inside.txt'),'WORKSTATION_FILE_ONLY');
 await fs.copyFile(path.join(root,'tests/fixtures/remote-preview.png'),path.join(directory,'sample.png'));await fs.copyFile(path.join(root,'tests/fixtures/android-smoke.pdf'),path.join(directory,'sample.pdf'));
 await fs.writeFile(path.join(directory,'bad.png'),'damaged-image');await fs.writeFile(path.join(directory,'large.txt'),'a'.repeat(1024*1024+1));
 app=await createApp({...config,state,roots:[directory],token,port:3133,desktopDisplay:null,browserCdpUrl:null});await new Promise(resolve=>app.server.listen(3133,'127.0.0.1',resolve));
 await fs.writeFile(credential,JSON.stringify({token,directory}),{mode:0o600});await command(['push',credential,external]);await fs.rm(credential);
 await command(['reverse','tcp:3133','tcp:3133']);
 const output=await command(['shell','am','instrument','-w','-r','-e','ownedFilesFixture','true','-e','ownedProductionFiles','true','-e','class','com.tars.agent.mobile.WorkstationFilesTest','com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
 await fs.writeFile(path.join(root,'.state/real-native-files.log'),output.stdout+output.stderr);
 if(!output.stdout.includes('OK (1 test)'))throw new Error('Native production file gate failed; inspect owned log');
 console.log('Actual production gateway/authentication/filesystem: native text/image/PDF/damaged file, missing directory clears prior records, oversized text rejected, actual Android provider export/cancel verified.');
}finally{await command(['shell','rm','-f',external]).catch(()=>{});await command(['reverse','--remove','tcp:3133']).catch(()=>{});await app?.close();await fs.rm(state,{recursive:true,force:true});await fs.rm(directory,{recursive:true,force:true})}
