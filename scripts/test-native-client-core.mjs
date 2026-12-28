import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned emulator acceptance must be explicit');
const run=promisify(execFile),root=process.cwd(),device='emulator-5556';
const adb=path.join(process.env.ANDROID_HOME||'/home/tars/Android/Sdk','platform-tools',process.platform==='win32'?'adb.exe':'adb');
const optimized=process.env.TARS_TEST_OPTIMIZED_NATIVE==='true',variant=optimized?'benchmark':'debug';
const command=args=>run(adb,['-s',device,...args],{timeout:180000,maxBuffer:8*1024*1024});
const avd=(await command(['emu','avd','name'])).stdout.split('\n')[0].trim();
if(avd!=='Pixel_3a_API_36_extension_level_17_x86_64')throw new Error('Core tests require the existing owned development emulator');
const buildIdentity={};
for(const [id,file] of [
 ['com.tars.agentremote',`android/client/build/outputs/apk/${variant}/client-${variant}.apk`],
 ['com.tars.agentremote.test',`android/client/build/outputs/apk/androidTest/${variant}/client-${variant}-androidTest.apk`]
]){
 const expected=createHash('sha256').update(await fs.readFile(file)).digest('hex');
 const location=(await command(['shell','pm','path',id])).stdout.trim();
 if(!/^package:\/data\/app\/[A-Za-z0-9_~+./=-]+\/base\.apk$/.test(location))throw new Error('Expected one installed owned APK');
 const actual=(await command(['shell','sha256sum',location.slice(8)])).stdout.split(/\s/)[0];
 if(actual!==expected)throw new Error('Installed native core build differs from the artifact under test');
 buildIdentity[id]={file,sha256:actual};
}
const suites=[
 'DesktopGeometryTest','RemoteKeyboardTest','MultipleWorkstationsPocTest','RemoteStateIsolationTest',
 'WorkstationAddressInteractionTest','DesktopOnlyPairingTest','PhoneFilesInteractionTest',
 'local.LocalAgentPocTest','local.NativePhoneTaskTest'
];
const directory=path.join(root,'.state/native-client-core',randomUUID());await fs.mkdir(directory,{recursive:true});
const sourceCommit=(await run('git',['rev-parse','HEAD'])).stdout.trim();
const uncommittedChanges=(await run('git',['status','--porcelain'])).stdout.trim().length>0;
const report={buildIdentity,sourceCommit,uncommittedChanges,device,avd,suites:[],passed:false,
 scope:'Phone model protocol fixtures, actual phone harness/files/UI, workstation state isolation and geometry; no live provider account or release acceptance'};
try{
 for(const suite of suites){
  const output=await command(['shell','am','instrument','-w','-r','-e','class','com.tars.agent.mobile.'+suite,'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
  const filename=suite.replaceAll('.','-')+'.log';await fs.writeFile(path.join(directory,filename),output.stdout+output.stderr);
  const result=output.stdout.match(/OK \((\d+) tests?\)/);
  report.suites.push({suite,passed:!!result,tests:result?Number(result[1]):0,log:filename});
  if(!result)throw new Error('Native core suite failed: '+suite+'; evidence: '+directory);
  console.log('Passed native core suite:',suite,result[1]);
 }
 report.passed=true;
}finally{await fs.writeFile(path.join(directory,'report.json'),JSON.stringify(report,null,2)+'\n');}
