import fs from 'node:fs/promises';
const productStage = JSON.parse(await fs.readFile(new URL('../config/embedded-network.json', import.meta.url), 'utf8'));
if (productStage.status !== 'release-approved') {
  throw new Error('New product is still an architecture prototype. Legacy release packaging is blocked; complete new client and desktop acceptance first.');
}
if ((await fs.readFile(new URL('../.state/delivery-hold', import.meta.url), 'utf8').catch(() => ''))) {
  throw new Error('Delivery is on hold: new architecture and acceptance are unfinished. Use explicit module debug builds for technical experiments.');
}

import {stageAndroidAssets} from './stage-android-assets.mjs';
import {stageNativeFonts} from './stage-native-fonts.mjs';
await stageAndroidAssets();
await stageNativeFonts();
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {ROOT} from '../src/config.mjs';
import os from 'node:os';
const win=process.platform==='win32';
const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT||(win?path.join(process.env.LOCALAPPDATA||os.homedir(),'Android','Sdk'):path.join(os.homedir(),'Android','Sdk'));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,'bin',win?'java.exe':'java'):'java';
const signing=path.join(ROOT,'.state','android-signing');await fs.mkdir(signing,{recursive:true,mode:0o700});
const password=path.join(signing,'password'),keystore=path.join(signing,'release.jks');
try {await fs.access(password);}catch {await fs.writeFile(password,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});}
try {await fs.access(keystore);}catch {
  execFileSync('keytool',['-genkeypair','-keystore',keystore,'-storepass:file',password,'-keypass:file',password,'-alias','tars-agent','-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=Tars Agent Local, OU=Personal Development, O=Tars, C=CN'],{stdio:'inherit'});
  await fs.chmod(keystore,0o600);
}
execFileSync(java,['-classpath',path.join(ROOT,'android','gradle','wrapper','gradle-wrapper.jar'),'org.gradle.wrapper.GradleWrapperMain','-p',path.join(ROOT,'android'),':client:assembleRelease',':client:lintRelease',...process.env.TARS_ANDROID_OFFLINE==='1'?['--offline']:[]],{env:{...process.env,ANDROID_HOME:sdk},stdio:'inherit'});
const metadata=JSON.parse(await fs.readFile(path.join(ROOT,'android/client/build/outputs/apk/release/output-metadata.json'),'utf8'));
if(metadata.applicationId!=='com.tars.agentremote'||metadata.variantName!=='release'||metadata.elements?.length!==1)throw new Error('Unexpected native release identity');
const version=metadata.elements[0].versionName;
if(!/^\d+\.\d+\.\d+$/.test(version))throw new Error('Invalid native release version');
const dist=path.join(ROOT,'dist');await fs.mkdir(dist,{recursive:true});
const aligned=path.join(dist,'aligned.apk'),apk=path.join(dist,`Tars-Agent-${version}.apk`);
const binary=name=>path.join(sdk,'build-tools','36.1.0',name+(win?'.exe':''));
execFileSync(binary('zipalign'),['-f','-p','4',path.join(ROOT,'android/client/build/outputs/apk/release/client-release-unsigned.apk'),aligned],{stdio:'inherit'});
const signer=['-jar',path.join(sdk,'build-tools','36.1.0','lib','apksigner.jar')];
execFileSync(java,[...signer,'sign','--ks',keystore,'--ks-key-alias','tars-agent','--ks-pass','file:'+password,'--out',apk,aligned],{stdio:'inherit'});
execFileSync(java,[...signer,'verify','--verbose',apk],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(ROOT,'scripts/verify-native-release-jni.mjs'),apk],{stdio:'inherit'});
await fs.unlink(aligned);
const manifest=execFileSync(binary('aapt2'),['dump','xmltree',apk,'--file','AndroidManifest.xml'],{encoding:'utf8'});
if(!manifest.includes('com.tars.agent.mobile.AgentActivity')||/MainActivity|LegacyActivity|MediaSurfacePocActivity|E: profileable|android:debuggable[^\n]*=true/.test(manifest))throw new Error('Signed artifact is not the native production client');
if((await fs.stat(apk)).size<50*1024*1024)throw new Error('Delivery APK does not meet the user minimum of 50 MiB');

console.log('Signed native APK: '+apk);
