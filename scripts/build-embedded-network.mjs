// Reproducible prototype source preparation; does not register a node or modify system networking.
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {ROOT} from '../src/config.mjs';
const metadata=JSON.parse(await fs.readFile(path.join(ROOT,'config/embedded-network.json'),'utf8'));
const source=path.join(ROOT,'.state/upstream/tailscale-android');
const go=process.env.TARS_GO||path.join(ROOT,'.state/toolchains/go/bin/go');
const mobile=process.env.TARS_GOMOBILE||path.join(ROOT,'.state/toolchains/go-bin/gomobile');
const sdk=process.env.ANDROID_HOME;if(!sdk)throw new Error('Set ANDROID_HOME');
try{await fs.access(source);}catch{execFileSync('git',['clone','--no-checkout',metadata.androidSource.repository,source],{stdio:'inherit'});}
execFileSync('git',['fetch','origin',metadata.androidSource.commit],{cwd:source,stdio:'inherit'});
execFileSync('git',['checkout','--detach',metadata.androidSource.commit],{cwd:source,stdio:'inherit'});
const env={...process.env,PATH:path.dirname(go)+path.delimiter+path.dirname(mobile)+path.delimiter+process.env.PATH,GOFLAGS:'-p=4',GOMAXPROCS:'4',ANDROID_HOME:sdk};
const target=path.join(ROOT,'android/network-core/libs/libtailscale.aar');await fs.mkdir(path.dirname(target),{recursive:true});
execFileSync(mobile,['bind','-target','android/arm64,android/amd64','-androidapi','26','-tags','not_tailscale_go ts_omit_cachenetmap','-ldflags','-linkmode=external -extldflags=-Wl,-z,max-page-size=16384','-o',target,'./libtailscale'],{cwd:source,env,stdio:'inherit'});
await fs.copyFile(path.join(source,'LICENSE'),path.join(ROOT,'licenses/Tailscale-Android-BSD-3-Clause.txt'));
console.log('Built embedded core from pinned source. Authentication, VPN and media acceptance remain required.');
