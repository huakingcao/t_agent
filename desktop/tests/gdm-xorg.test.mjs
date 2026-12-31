import {test} from 'node:test';
import assert from 'node:assert/strict';
import {enableGdmXorg,assertGdmXorgUpdate} from '../src/gdm-xorg.mjs';
test('Xorg greeter configuration preserves authentication, accounts and unrelated settings',()=>{
 const source='[daemon]\n#WaylandEnable=false\nAutomaticLoginEnable=false\n[security]\nDisallowTCP=true\n';
 const result=enableGdmXorg(source);assert.match(result,/WaylandEnable=false/);assert.match(result,/AutomaticLoginEnable=false/);assert.match(result,/DisallowTCP=true/);assert.equal(enableGdmXorg(result),result);
 assert.equal(enableGdmXorg('[daemon]\nWaylandEnable=true\n'), '[daemon]\nWaylandEnable=false\n');assert.throws(()=>enableGdmXorg('\0'));
});
test('existing Xorg settings preserve formatting and remain upgradeable with a prior backup',()=>{
 for(const line of ['WaylandEnable=false','  WaylandEnable = false  ','\tWaylandEnable\t=\tfalse\r']){
  const source='[daemon]\n'+line+'\nAutomaticLoginEnable=true\nAutomaticLogin=acceptance\n';
  assert.equal(enableGdmXorg(source),source);
  assert.equal(assertGdmXorgUpdate(source,true),source);
 }
});
test('a changed GDM setting with an existing backup is rejected before service changes',()=>{
 assert.throws(()=>assertGdmXorgUpdate('[daemon]\nWaylandEnable=true\n',true),/Existing GDM backup differs/);
 assert.equal(assertGdmXorgUpdate('[daemon]\nWaylandEnable=true\n',false),'[daemon]\nWaylandEnable=false\n');
});
