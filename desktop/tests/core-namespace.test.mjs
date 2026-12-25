import test from 'node:test';
import assert from 'node:assert/strict';
import {patchCoreSource,coreGuid} from '../src/core-namespace.mjs';
import {NetworkCore} from '../src/network.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
test('patch isolates Windows identity and rejects upstream drift',()=>{
 const original='const WintunInterfaceDesc = "Tailscale Tunnel"\nconst WintunInterfaceGUID = "{37217669-42da-4657-a55b-0d995d328250}"';
 const changed=patchCoreSource('tsconst/tsconst.go',original);
 assert.ok(changed.includes('TarsAgent Tunnel'));assert.ok(changed.includes(coreGuid));
 assert.throws(()=>patchCoreSource('tsconst/tsconst.go',changed),/mismatch/);
 assert.throws(()=>patchCoreSource('tsconst/tsconst.go',original+'\n'+original),/mismatch/);
 const windows='\t"golang.zx2c4.com/wintun"\nconst serviceName = "Tailscale"\nerr := wintun.Uninstall()';
 const safe=patchCoreSource('cmd/tailscaled/tailscaled_windows.go',windows);
 assert.ok(safe.includes('TarsAgentNetwork'));assert.ok(!safe.includes('wintun.Uninstall()'));
 const registry='regBase       = `SOFTWARE\\Tailscale IPN`\nregPolicyBase = `SOFTWARE\\Policies\\Tailscale`';
 const privateRegistry=patchCoreSource('util/winutil/winutil_windows.go',registry);
 assert.ok(privateRegistry.includes('SOFTWARE\\TarsAgent'));assert.ok(!privateRegistry.includes('Tailscale'));
 const acl=patchCoreSource('paths/paths_windows.go','strings.ToLower(filepath.Base(dirPath)) != "tailscale"');
 assert.ok(acl.includes('"tarsagent"'));
});
test('Windows user pipe explicitly requests dev ACL mode; Linux system tunnel has product name',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'tars-core-mode-'));
 try{
  for(const platform of ['windows','linux']){
   let options;const core=new NetworkCore({binary:process.execPath,stateDirectory:root,platform:platform==='windows'?'win32':platform,supervisorFactory:o=>(options=o,{stop:async()=>{}})});
   await core.prepare({userspace:false});
   assert.ok(options.args.includes(platform==='windows'?'--windows-mode=dev':'--tun=tarsagent0'));
  }
 }finally{await fs.rm(root,{recursive:true,force:true})}
});
test('installed Windows network attaches to exact protected pipe without spawning or stopping SCM',async()=>{
 let calls=0;const root=await fs.mkdtemp(path.join(os.tmpdir(),'tars-system-core-'));
 try{
  const core=new NetworkCore({binary:process.execPath,stateDirectory:root,platform:'win32',systemService:true,
   supervisorFactory:()=>{throw new Error('System service must not be a UI child')},
   bridgeRequest:async request=>{calls++;assert.equal(request.socket,'\\\\.\\pipe\\ProtectedPrefix\\Administrators\\TarsAgent\\network');return {BackendState:'NeedsLogin'}}});
  await assert.rejects(core.prepare({userspace:true}),/system tunnel/);
  await core.prepare({userspace:false});assert.equal(core.supervisor.phase,'running');assert.equal(calls,1);
  await core.stop();assert.equal(core.supervisor.phase,'running');
 }finally{await fs.rm(root,{recursive:true,force:true})}
});

test('renamed state root preserves TLS storage and isolates log migration from standalone Tailscale',()=>{
 const original='case "windows":\n\t\treturn "Tailscale"\nstrings.EqualFold(filepath.Base(dir), "tailscale")';
 const changed=patchCoreSource('cmd/tailscaled/tailscaled.go',original);
 assert.ok(changed.includes('strings.EqualFold(filepath.Base(dir), "tarsagent")'));
 assert.throws(()=>patchCoreSource('cmd/tailscaled/tailscaled.go',original.replace('"tailscale"','"other"')),/mismatch/);
 assert.equal(patchCoreSource('cmd/tailscaled/syspolicy.go','return filepath.Join(pd, "Tailscale", "syspolicy.json")'),'return filepath.Join(pd, "TarsAgent", "syspolicy.json")');
 const logs=[
 '\t\t\tdir := filepath.Join(os.Getenv("ProgramData"), "Tailscale")',
 '\t\tdir := filepath.Join(os.Getenv("LocalAppData"), "Tailscale")',
 '\t\td := filepath.Join(cacheDir, "Tailscale")',
 '\t\t\toldDir := filepath.Join(os.Getenv("LocalAppData"), "Tailscale")',
 'os.MkdirTemp("", "tailscaled-log-*")',
 'strings.EqualFold(filepath.Base(exe), "tailscaled.exe")'
 ].join('\n');
 const isolated=patchCoreSource('logpolicy/logpolicy.go',logs);
 assert.ok(!isolated.includes('"Tailscale"'));
 assert.ok(isolated.includes('tars-agent-network.exe'));
 assert.ok(isolated.includes('oldDir := filepath.Join(os.Getenv("LocalAppData"), "TarsAgent")'));
 assert.throws(()=>patchCoreSource('logpolicy/logpolicy.go',isolated),/mismatch/);
 assert.throws(()=>patchCoreSource('logpolicy/logpolicy.go',logs+'\n'+logs),/mismatch/);
});

test('Windows firewall commands isolate every rule name and reject pinned-source drift',()=>{
 const file='wgengine/router/osrouter/router_windows.go';
 // Preserve an unrelated provider name to detect accidental broad branding changes.
 const original='// Tailscale network provider\n'+Array(7).fill('name=Tailscale-In').concat(Array(8).fill('name=Tailscale-Process')).join('\n');
 const changed=patchCoreSource(file,original);
 assert.equal(changed.match(/name=TarsAgent-In/g).length,7);
 assert.equal(changed.match(/name=TarsAgent-Process/g).length,8);
 assert.ok(changed.includes('// Tailscale network provider'));
 for(const invalid of [changed,original.replace('name=Tailscale-In','name=Other-In'),original+'\nname=Tailscale-Process'])
  assert.throws(()=>patchCoreSource(file,invalid),/Pinned-source patch mismatch/);
});
