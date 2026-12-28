import test from 'node:test';import assert from 'node:assert/strict';
import {graphicalSession} from '../src/graphical-session.mjs';
test('graphical login accepts explicit screen and retains its own authority',()=>{
 assert.deepEqual(graphicalSession({DISPLAY:':2.0',XAUTHORITY:'/run/user/1000/gdm/Xauthority'},'/home/owner'),{display:':2.0',authority:'/run/user/1000/gdm/Xauthority'});
});
test('autostart with missing inherited display uses only the current user manager environment',()=>{
 assert.deepEqual(graphicalSession({},'/home/owner','UNRELATED=ignored\nDISPLAY=:3\nXAUTHORITY=/home/owner/.Xauthority\n'),{display:':3',authority:'/home/owner/.Xauthority'});
});
test('current session takes precedence over a previous manager session',()=>{
 assert.equal(graphicalSession({DISPLAY:':4',XAUTHORITY:'/run/user/1000/current'},'/home/owner','DISPLAY=:3\nXAUTHORITY=/home/owner/old').display,':4');
});
test('missing or malformed graphical sessions are rejected rather than guessed',()=>{
 for(const DISPLAY of [undefined,'localhost:0','0',':0;whoami',':0\n',':0.-1'])assert.throws(()=>graphicalSession({DISPLAY},'/home/owner'));
 assert.throws(()=>graphicalSession({DISPLAY:':0',XAUTHORITY:'relative'},'/home/owner'));
});

test('unlogged workstation service waits for DISPLAY instead of exhausting restart budget',async()=>{
 const {linuxServicePlan}=await import('../src/linux-service-plan.mjs');
 const plan=linuxServicePlan({installDirectory:'/opt/tars-agent/owned',userStateDirectory:'/home/owner/work',userId:1000,display:':2.0',xauthority:'/home/owner/.Xauthority'});
 assert.match(plan.workstation.content,/ConditionEnvironment=DISPLAY/);
 assert.doesNotMatch(plan.gateway.content,/ConditionEnvironment=DISPLAY/);
});
