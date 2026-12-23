import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {toSigned32bit} from '../node_modules/@novnc/novnc/core/util/int.js';

// Exercise pointer mapping through the actual pinned noVNC Display implementation.
const displaySource=(await fs.readFile(new URL('../node_modules/@novnc/novnc/core/display.js',import.meta.url),'utf8')).replace(/^import .*;$/gm,'').replace('export default class Display','class Display');
const clientSource=(await fs.readFile(new URL('../public/remote-viewport.js',import.meta.url),'utf8')).replace(/^import .*;$/gm,'').replace('export default class ViewportRFB','class ViewportRFB').replace('export function installFrameCadence','function installFrameCadence');
const canvas=()=>({width:0,height:0,style:{},dataset:{},getContext:()=>({drawImage(){},getImageData(){return {};},putImageData(){}})});
const makeDisplay=new Function('document','Log','target','toSigned32bit',displaySource+';return new Display(target);');
class BaseRFB {
 constructor(){this._canvas=canvas();this._display=makeDisplay({createElement:canvas},{Debug(){}},this._canvas,toSigned32bit);this._display.resize(3440,1440);this._screen={style:{}};}
 _setClippingViewport(){}
 _updateClip(){}
 _updateScale(){}
}
const Client=new Function('RFB','navigator',clientSource+';return ViewportRFB;')(BaseRFB,{userAgent:'Node regression'});
const cadence=new Function('RFB',clientSource+';return installFrameCadence;')(BaseRFB);
test('cropped remote canvas retains exact full-desktop pointer coordinates across pan and zoom',()=>{
 const client=new Client();
 for(const scale of [0.1,0.5,1,1.5,2])for(const x of [0,130,3200])for(const y of [0,200,1200]){
  client.setViewport({x,y,width:356/scale,height:486/scale,scale});
  const c=client._canvas,origin={x:Number(c.dataset.viewportX),y:Number(c.dataset.viewportY)};
  assert.ok(c.width<=Math.min(3440,Math.ceil(356/scale)));assert.ok(c.height<=Math.min(1440,Math.ceil(486/scale)));
  for(const point of [[0,0],[c.width-1,c.height-1],[Math.floor(c.width/2),Math.floor(c.height/2)]]){
   assert.equal(client._display.absX(point[0]*scale),origin.x+point[0]);
   assert.equal(client._display.absY(point[1]*scale),origin.y+point[1]);
  }
 }
 assert.deepEqual(client.desktopSize,{width:3440,height:1440});
 assert.throws(()=>client.setViewport({x:0,y:0,width:356,height:486,scale:NaN}),/Invalid/);
});

test('hybrid Android cadence retains dirty regions and flush waits for actual upstream paint',async()=>{
 const client=new Client(),d=client._display;let now=0,scheduled;const calls=[];d._targetCtx.drawImage=(...args)=>calls.push(args);
 const stop=cadence(d,{clock:()=>now,schedule:fn=>{scheduled=fn;return 1;},cancel:()=>{scheduled=null;}});
 d._damage(10,10,10,10);d.flip();assert.equal(calls.length,1);
 now=20;d._damage(20,20,10,10);d.flip();now=40;d._damage(30,30,10,10);d.flip();assert.equal(calls.length,1);
 let flushed=false;const ready=d.flush().then(()=>{flushed=true;});await Promise.resolve();assert.equal(flushed,false);
 now=100;scheduled();await ready;assert.equal(calls.length,2);assert.deepEqual(calls[1].slice(1),[20,20,20,20,20,20,20,20]);
 now=120;d._damage(40,40,10,10);d.flip();const cancelled=d.flush();stop();await cancelled;assert.equal(calls.length,2);
});
