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
