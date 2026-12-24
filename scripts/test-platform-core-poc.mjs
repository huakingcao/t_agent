import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {NetworkCore} from '../desktop/src/network.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Explicit test mode required');
const root=process.cwd(),binary=path.join(root,'.state/desktop-core-build',process.platform==='win32'?'tars-agent-network.exe':'tars-agent-network');
await fs.access(binary);
const state=await fs.mkdtemp(path.join(root,'.state/platform-core-poc-'));
const core=new NetworkCore({binary,stateDirectory:path.join(state,'network')});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
try{
 const supervisor=await core.prepare({userspace:true});supervisor.start();
 let status;const deadline=Date.now()+30000;
 while(Date.now()<deadline){try{status=await core.status();if(status.BackendState)break}catch{}await sleep(100)}
 assert.ok(['NeedsLogin','Stopped','NoState'].includes(status?.BackendState),'Fresh private core must serve its own LocalAPI');
 assert.ok(!status?.CurrentTailnet,'Test must not join a user network');
 const pid=supervisor.process.pid;supervisor.start();assert.equal(pid,supervisor.process.pid);
 await core.stop();assert.equal(supervisor.process,null);
 console.log('Platform bundled core started, served private LocalAPI and stopped; no system VPN or joined-node claim.');
}finally{await core.stop();await fs.rm(state,{recursive:true,force:true})}
