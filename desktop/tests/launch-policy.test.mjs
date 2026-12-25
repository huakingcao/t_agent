import test from 'node:test';
import assert from 'node:assert/strict';
import {validateDesktopLaunch} from '../src/launch-policy.mjs';
test('installed companions start without development flags on normal user desktops',()=>{
 for(const [platform,display] of [['linux',':1'],['linux',':0'],['win32',undefined]])
  assert.doesNotThrow(()=>validateDesktopLaunch({packaged:true,argv:[],platform,display}));
});
test('source experiments retain explicit consent and isolated Linux displays',()=>{
 assert.throws(()=>validateDesktopLaunch({packaged:false,argv:[],platform:'linux',display:':98'}),/explicit/);
 assert.throws(()=>validateDesktopLaunch({packaged:false,argv:['--architecture-prototype'],platform:'linux',display:':1'}),/isolated/);
 assert.doesNotThrow(()=>validateDesktopLaunch({packaged:false,argv:['--architecture-prototype'],platform:'linux',display:':98'}));
});
