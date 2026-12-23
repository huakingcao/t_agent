import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {loadConfig,ROOT,APP_VERSION} from '../src/config.mjs';
import path from 'node:path';
import os from 'node:os';
const config=await loadConfig(),adb=path.join(process.env.ANDROID_HOME||path.join(os.homedir(),'Android','Sdk'),'platform-tools',process.platform==='win32'?'adb.exe':'adb');
const device=process.env.TARS_TEST_ANDROID_DEVICE||'emulator-5556';
const run=args=>execFileSync(adb,['-s',device,...args],{encoding:'utf8',timeout:180000});
for(const apk of ['android/app/build/outputs/apk/debug/app-debug.apk','android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk'])console.log(run(['install','-r',path.join(ROOT,apk)]));
const endpoint=process.env.TARS_TEST_ENDPOINT||'http://127.0.0.1:3088/';if(device.startsWith('emulator-')&&new URL(endpoint).hostname==='127.0.0.1')run(['shell','settings','put','global','http_proxy',':0']);const authEndpoint=process.env.TARS_TEST_AUTH_ENDPOINT||`http://127.0.0.1:${config.port}`;for(const port of new Set([3088,Number(new URL(endpoint).port||443)]))run(['reverse',`tcp:${port}`,`tcp:${port}`]);
const response=await fetch(authEndpoint+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:config.token})});
if(!response.ok)throw new Error('测试工作台认证失败');
const cookie=response.headers.get('set-cookie').split(';')[0];
const output=run(['shell','am','instrument','-w','-e','class','com.tars.agentremote.NativeResilienceTest,com.tars.agentremote.RemoteSmokeTest','-e','endpoint',process.env.TARS_TEST_ENDPOINT||'http://127.0.0.1:3088/','-e','pairCookie',cookie,'-e','isolatedDesktop',process.env.TARS_TEST_ISOLATED_DESKTOP||'false','-e','activeThread',process.env.TARS_TEST_THREAD||(()=>{throw new Error('Set TARS_TEST_THREAD to a dedicated desktop test chat; never use a real work chat.');})(),'-e','workDirectory',ROOT,'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
await fs.writeFile(path.join(ROOT,process.env.TARS_TEST_REPORT_DIRECTORY||'docs',`android-${APP_VERSION.replaceAll('.','')}-instrumentation.txt`),output);
console.log(output);if(!output.includes('OK (9 tests)'))process.exitCode=1;

if(output.includes('OK (9 tests)')){
  const frames=run(['shell','run-as','com.tars.agentremote','cat','files/animation-framestats.txt']);
  await fs.writeFile(path.join(ROOT,process.env.TARS_TEST_REPORT_DIRECTORY||'docs',`android-${APP_VERSION.replaceAll('.','')}-animation-frames.txt`),frames);
  const value=name=>Number(frames.match(new RegExp(name+': ([0-9.]+)'))?.[1]);
  const metrics={p50:value('50th percentile'),p95:value('95th percentile'),p99:value('99th percentile'),jankyPercent:Number(frames.match(/Janky frames: \d+ \(([0-9.]+)%\)/)?.[1])};
  console.log('Android animation release gate:',metrics);
  if(!Object.values(metrics).every(Number.isFinite)||metrics.p50>17||metrics.p95>25||metrics.p99>34||metrics.jankyPercent>15)throw new Error('Android animation release gate failed; do not publish.');
}
