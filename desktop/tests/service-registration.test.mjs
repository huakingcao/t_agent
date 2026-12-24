import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseServiceRegistration} from '../src/service-registration.mjs';

test('installed UI uses the exact service profile on Linux and Windows',()=>{
 const linux={schema:1,platform:'linux',owner:'1001',workstationState:'/home/用户/.local/share/Tars Agent/workstation'};
 assert.deepEqual(parseServiceRegistration(JSON.stringify(linux),{platform:'linux',owner:'1001'}),{
  workstationState:linux.workstationState,systemService:true,socketPath:'/run/tars-agent-network/core.sock'});
 const windows={schema:1,platform:'win32',owner:'S-1-5-21-123-1001',workstationState:'C:\\Users\\用户\\AppData\\Roaming\\Tars Agent\\workstation'};
 assert.deepEqual(parseServiceRegistration(JSON.stringify(windows),{platform:'win32',owner:windows.owner}),{workstationState:windows.workstationState,systemService:true});
 assert.throws(()=>parseServiceRegistration(JSON.stringify(linux),{platform:'linux',owner:'1002'}),/another desktop user/);
 assert.throws(()=>parseServiceRegistration(JSON.stringify(linux),{platform:'win32',owner:'1001'}),/another desktop user/);
 for(const workstationState of ['relative','/home/user/../other','/home/user\nother'])
  assert.throws(()=>parseServiceRegistration(JSON.stringify({...linux,workstationState}),{platform:'linux',owner:'1001'}),/state path/);
 assert.throws(()=>parseServiceRegistration(' '.repeat(4097),{platform:'linux',owner:'1001'}),/exceeds/);
});
