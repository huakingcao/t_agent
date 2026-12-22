import test from 'node:test';
import assert from 'node:assert/strict';
import {DesktopTools} from '../src/desktop.mjs';
test('manual input rejects stale frames, changed geometry and unsupported actions',async()=>{
  const desktop=new DesktopTools({desktopDisplay:':test'});
  desktop.geometry=async()=>({width:100,height:100});
  let calls=0;desktop.call=async()=>{calls++;return {ok:true};};
  await assert.rejects(desktop.input('missing','click',{}),/过期/);
  desktop.frames.set('old',{width:100,height:100,createdAt:Date.now()-31000});
  await assert.rejects(desktop.input('old','click',{}),/过期/);
  desktop.frames.set('changed',{width:101,height:100,createdAt:Date.now()});
  await assert.rejects(desktop.input('changed','click',{}),/变化/);
  desktop.frames.set('valid',{width:100,height:100,createdAt:Date.now()});
  await assert.rejects(desktop.input('valid','shell',{}),/不支持/);
  await desktop.input('valid','click',{x:10,y:10});assert.equal(calls,1);
});
test('desktop input validates bounds and command arguments before execution',async()=>{
  const desktop=new DesktopTools({desktopDisplay:':test'});desktop.geometry=async()=>({width:100,height:100});
  await assert.rejects(desktop.call('click',{x:100,y:0}),/坐标/);
  await assert.rejects(desktop.call('drag',{x:0,y:0,toX:-1,toY:0}),/坐标/);
  await assert.rejects(desktop.call('key',{key:'ctrl+c; touch /tmp/no'}),/按键/);
  await assert.rejects(desktop.call('scroll',{direction:'down',amount:21}),/滚动/);
});
