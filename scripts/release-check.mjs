// Run with a GPU-capable emulator and test-mobile-network.mjs already running.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
const client=process.env.TARS_RELEASE_CLIENT||'native';
if(!['native','legacy'].includes(client))throw new Error('Unknown release client');
if(!process.env.TARS_TEST_THREAD||!process.env.TARS_TEST_ENDPOINT)throw new Error('Provide dedicated TARS_TEST_THREAD and real Tailscale HTTPS TARS_TEST_ENDPOINT');
const run=(...args)=>execFileSync(process.execPath,args,{stdio:'inherit',env:process.env});
run('scripts/prepare-acceptance-fixtures.mjs');
run('--test',...fs.readdirSync('tests').filter(name=>name.endsWith('.test.mjs')).map(name=>'tests/'+name));
for(const file of ['test-real-history','test-connection-ui','test-recovery-ui','test-workflow-recovery','test-web-ui','test-tailnet-ui','test-task-roundtrip','test-workstation-tools','test-active-chat','test-web-performance'])run('scripts/'+file+'.mjs');
process.env.TARS_TEST_SOAK_SECONDS=process.env.TARS_TEST_SOAK_SECONDS||'120';run('scripts/test-desktop-quality.mjs');run('scripts/test-display-modes.mjs');
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||!process.env.TARS_TEST_ANDROID_ENDPOINT||!process.env.TARS_TEST_AUTH_ENDPOINT)throw new Error('Android acceptance requires start-isolated-desktop.mjs, TARS_TEST_ISOLATED_DESKTOP=true, and isolated endpoint/auth endpoint');
if(client==='native'){
 run('scripts/test-native-client-suite.mjs');
 console.log('Current native regression checks passed; final signed online, embedded-network/platform and exact-source CI gates still required.');
}else{
 process.env.TARS_TEST_ENDPOINT=process.env.TARS_TEST_ANDROID_ENDPOINT;run('scripts/test-viewport-ui.mjs');run('scripts/test-android.mjs');run('scripts/test-android-process-death.mjs');run('scripts/test-android-live-desktop.mjs');run('scripts/test-native-android.mjs');run('scripts/test-native-layout.mjs');run('scripts/test-native-process-death.mjs');
 console.log('Legacy regression checks passed; these do not validate the new native client.');
}
