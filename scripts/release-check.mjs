// Run with a GPU-capable emulator and test-mobile-network.mjs already running.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
if(!process.env.TARS_TEST_THREAD||!process.env.TARS_TEST_ENDPOINT)throw new Error('Provide dedicated TARS_TEST_THREAD and real Tailscale HTTPS TARS_TEST_ENDPOINT');
const run=(...args)=>execFileSync(process.execPath,args,{stdio:'inherit',env:process.env});
run('--test',...fs.readdirSync('tests').filter(name=>name.endsWith('.test.mjs')).map(name=>'tests/'+name));
for(const file of ['test-connection-ui','test-recovery-ui','test-web-ui','test-tailnet-ui','test-task-roundtrip','test-web-performance','test-desktop-quality'])run('scripts/'+file+'.mjs');
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||!process.env.TARS_TEST_ANDROID_ENDPOINT||!process.env.TARS_TEST_AUTH_ENDPOINT)throw new Error('Android acceptance requires start-isolated-desktop.mjs, TARS_TEST_ISOLATED_DESKTOP=true, and isolated endpoint/auth endpoint');
process.env.TARS_TEST_ENDPOINT=process.env.TARS_TEST_ANDROID_ENDPOINT;run('scripts/test-android.mjs');
console.log('Release checks passed. Build/sign the APK and verify Linux/Windows CI before publishing.');
