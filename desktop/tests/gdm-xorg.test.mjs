import {test} from 'node:test';
import assert from 'node:assert/strict';
import {enableGdmXorg} from '../src/gdm-xorg.mjs';
test('Xorg greeter configuration preserves authentication, accounts and unrelated settings',()=>{
 const source='[daemon]\n#WaylandEnable=false\nAutomaticLoginEnable=false\n[security]\nDisallowTCP=true\n';
 const result=enableGdmXorg(source);assert.match(result,/WaylandEnable=false/);assert.match(result,/AutomaticLoginEnable=false/);assert.match(result,/DisallowTCP=true/);assert.equal(enableGdmXorg(result),result);
 assert.equal(enableGdmXorg('[daemon]\nWaylandEnable=true\n'), '[daemon]\nWaylandEnable=false\n');assert.throws(()=>enableGdmXorg('\0'));
});
