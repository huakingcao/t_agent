import {test} from 'node:test';
import assert from 'node:assert/strict';
import {linuxUpdateHandoff} from '../src/linux-update-handoff.mjs';
const identity={installation:'/opt/tars-agent/Tars Agent',archive:'/home/user/update/archive',manifest:'/home/user/update/manifest',owner:1000,ownerHome:'/home/user',display:':98',xauthority:'/home/user/.Xauthority',state:'/home/user/state'};
test('update handoff uses system service lifetime and argument arrays with no command interpolation',()=>{
 const result=linuxUpdateHandoff({...identity,archive:'/home/user/update/$(touch bad); archive'});
 assert.equal(result.command,'/usr/bin/pkexec');assert.equal(result.args[0],'/usr/bin/systemd-run');assert.ok(result.args.includes('--no-block'));assert.ok(result.args.includes('--property=OnFailure=tars-agent-update-recovery.service'));
 assert.ok(result.args.includes('update-signed'));assert.ok(result.args.includes('/home/user/update/$(touch bad); archive'));
 assert.match(result.unit,/^tars-agent-update-[a-f0-9]{24}$/);assert.ok(Object.isFrozen(result.args));
});
test('handoff rejects foreign installs, root owner and malformed user paths',()=>{
 for(const patch of [{installation:'/tmp/app'},{installation:'/opt/tars-agent/.hidden'},{owner:0},{state:'/home/other/state'},
  {ownerHome:'/'},{xauthority:'/run/user/1001/authority'},{display:':98\ncommand'},{manifest:'/home/user/../other/file'},
  {installation:'/opt/tars-agent/App\ncommand'},{archive:'relative'}])assert.throws(()=>linuxUpdateHandoff({...identity,...patch}));
});
