import test from 'node:test';
import assert from 'node:assert/strict';
import { genieGeometry } from '../public/motion.js';
test('DrawerSheet ends at original geometry and collapses toward trigger on close',()=>{
  for(const u of [0,.25,.5,.75,1]){
    const end=genieGeometry(660,500,{x:20,y:450},u,1);
    assert.deepEqual(end,{sx:1,sy:1,dx:0,dy:0});
    const closed=genieGeometry(660,500,{x:20,y:450},u,0);assert.equal(closed.dx,14);assert.equal(closed.dy,444);assert.ok(closed.sx<.03);
    const middle=genieGeometry(660,500,{x:20,y:450},u,.5);assert.ok(Object.values(middle).every(Number.isFinite));
  }
});
