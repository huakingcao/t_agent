import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {desktopCorePin,patchCoreSource,corePatchFiles} from '../desktop/src/core-namespace.mjs';
const root=process.cwd(),upstream=path.join(root,'.state/upstream/tailscale-core');
const stage=path.join(root,'.state/desktop-core-namespaced'),output=path.join(root,'.state/desktop-core-build');
function run(command,args,options={}){const result=spawnSync(command,args,{cwd:options.cwd||root,env:options.env||process.env,stdio:options.stdio||'inherit'});if(result.error)throw result.error;if(result.status!==0)throw new Error(`${command} failed (${result.status})`);return result.stdout}
try{await fs.access(path.join(upstream,'.git'))}catch{
 await fs.mkdir(path.dirname(upstream),{recursive:true});
 run('git',['clone','--no-checkout','https://github.com/tailscale/tailscale.git',upstream]);
 run('git',['checkout','--detach',desktopCorePin],{cwd:upstream});
}
const revision=run('git',['rev-parse','HEAD'],{cwd:upstream,stdio:'pipe'}).toString().trim();
if(revision!==desktopCorePin)throw new Error('Desktop upstream pin mismatch');
if(run('git',['status','--porcelain'],{cwd:upstream,stdio:'pipe'}).length)throw new Error('Upstream checkout must be clean');
await fs.mkdir(output,{recursive:true});
const archive=path.join(output,'pinned-source.tar');
run('git',['archive','--format=tar','--output',archive,desktopCorePin],{cwd:upstream});
await fs.mkdir(stage,{recursive:true});
run('tar',['-xf',archive,'-C',stage]);
for(const file of corePatchFiles){const target=path.join(stage,file);await fs.writeFile(target,patchCoreSource(file,await fs.readFile(target,'utf8')))}
await fs.copyFile(path.join(root,'desktop/core-tests/state_root_windows_test.go'),path.join(stage,'cmd/tailscaled/tars_state_root_windows_test.go'));
await fs.copyFile(path.join(root,'desktop/core-tests/self_https_test.go'),path.join(stage,'ipn/localapi/tars_self_https_test.go'));
await fs.copyFile(path.join(root,'desktop/core-tests/firewall_windows_test.go'),path.join(stage,'wgengine/router/osrouter/tars_firewall_windows_test.go'));
run(process.env.TARS_GO||path.join(root,'.state/toolchains/go/bin/go'),['test','./ipn/localapi','-run','^TestTarsSelfHTTPS','-count=1'],{cwd:stage,env:{...process.env,GOMAXPROCS:'4',GOFLAGS:'-p=4'}});
if(process.platform==='win32'){
 const nativeGo=process.env.TARS_GO||path.join(root,'.state/toolchains/go/bin/go');
 run(nativeGo,['test','./cmd/tailscaled','-run','^TestTarsAgentStateRoot$','-count=1'],{cwd:stage});
 run(nativeGo,['test','./wgengine/router/osrouter','-run','^TestTarsFirewallRuleIsolation$','-count=1'],{cwd:stage});
}
const bridge=path.join(stage,'cmd/tars-agent-core-bridge');await fs.mkdir(bridge,{recursive:true});await fs.copyFile(path.join(root,'desktop/core-bridge/main.go'),path.join(bridge,'main.go'));
const go=process.env.TARS_GO||path.join(root,'.state/toolchains/go/bin/go');
const results=[];
const platforms=process.env.TARS_CORE_BUILD_PLATFORM?[process.env.TARS_CORE_BUILD_PLATFORM]:['linux','windows'];
if(platforms.some(value=>!['linux','windows'].includes(value)))throw new Error('Unsupported core build platform');
if(platforms.includes('windows')){
 const pin=JSON.parse(await fs.readFile(path.join(root,'config/windows-network-driver.json'),'utf8'));
 const upstreamDriver=await fs.readFile(path.join(upstream,'tsconst/wintun/wintun.go'),'utf8');
 if(!upstreamDriver.includes('Version = "'+pin.version+'"')||!upstreamDriver.includes('SHA256 = "'+pin.sha256+'"'))throw new Error('Windows driver upstream pin changed');
 const archive=path.join(output,'wintun-'+pin.version+'.zip');let bytes;
 try{bytes=await fs.readFile(archive)}catch(error){if(error.code!=='ENOENT')throw error}
 if(!bytes||createHash('sha256').update(bytes).digest('hex')!==pin.sha256){
  const response=await fetch(pin.url,{signal:AbortSignal.timeout(120000)});if(!response.ok)throw new Error('Official Windows network driver download failed');
  bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>4*1024*1024||createHash('sha256').update(bytes).digest('hex')!==pin.sha256)throw new Error('Windows network driver archive checksum mismatch');
  await fs.writeFile(archive,bytes);
 }
 run(process.platform==='win32'?'python':'python3',['-c','import sys,zipfile,pathlib; z=zipfile.ZipFile(sys.argv[1]); out=pathlib.Path(sys.argv[2]); (out/"wintun.dll").write_bytes(z.read(sys.argv[3])); (out/"WINTUN-LICENSE.txt").write_bytes(z.read(sys.argv[4]))',archive,output,pin.binary,pin.license]);
 for(const file of ['wintun.dll','WINTUN-LICENSE.txt']){
  const contents=await fs.readFile(path.join(output,file));results.push({platform:'windows',architecture:'amd64',file,bytes:contents.length,sha256:createHash('sha256').update(contents).digest('hex')});
 }
}
for(const platform of platforms){
 const binary=path.join(output,platform==='windows'?'tars-agent-network.exe':'tars-agent-network');
 run(go,['build','-trimpath','-ldflags=-s -w','-o',binary,'./cmd/tailscaled'],{cwd:stage,env:{...process.env,GOOS:platform,GOARCH:'amd64',CGO_ENABLED:'0',GOMAXPROCS:'4',GOFLAGS:'-p=4'}});
 const bytes=await fs.readFile(binary);results.push({platform,architecture:'amd64',file:path.basename(binary),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
 if(platform==='windows'){
  const helper=path.join(output,'tars-agent-core-bridge.exe');
  run(go,['build','-trimpath','-ldflags=-s -w','-o',helper,'./cmd/tars-agent-core-bridge'],{cwd:stage,env:{...process.env,GOOS:'windows',GOARCH:'amd64',CGO_ENABLED:'0',GOMAXPROCS:'4',GOFLAGS:'-p=4'}});
  const data=await fs.readFile(helper);results.push({platform,architecture:'amd64',file:path.basename(helper),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
 }
}
await fs.writeFile(path.join(output,'build.json'),JSON.stringify({upstream:desktopCorePin,namespace:'TarsAgent',patchFiles:corePatchFiles,results,systemServiceAcceptance:false},null,2));
console.log('Built isolated desktop core names; real service/VPN installer acceptance remains pending.');
