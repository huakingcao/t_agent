// Real RandR switches in a nested desktop, never on the user's desktop.
import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import fs from 'node:fs/promises';import {DesktopTools} from '../src/desktop.mjs';import {DisplaySettings} from '../src/display-settings.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||process.env.TARS_TEST_DISPLAY!==':96')throw new Error('Require owned nested :96 desktop');
const children=[];const wait=ms=>new Promise(r=>setTimeout(r,ms));
for(const display of [95,96])if(await fs.access('/tmp/.X'+display+'-lock').then(()=>true,()=>false))throw new Error('Nested test display already occupied');
const start=(binary,args,env=process.env)=>{const p=spawn(binary,args,{env,stdio:'ignore'});children.push(p);return p;};
start('Xvfb',[':95','-screen','0','1600x1200x24','-s','0','-ac','-nolisten','tcp']);await wait(600);start('Xephyr',[':96','-screen','1280x960','-resizeable','-ac','-nolisten','tcp'],{...process.env,DISPLAY:':95'});await wait(700);
const desktop=new DesktopTools({desktopDisplay:':96'}),settings=new DisplaySettings(desktop,{timeout:1200});
const initial=await desktop.displayModes(),output=initial.outputs[0],mode=output.modes.find(m=>m.id!==output.current&&m.width>=640&&m.width<=1024);assert.ok(mode,'Require multiple real RandR modes');
try{
 const old=await desktop.frame();const applied=await settings.change({output:output.id,mode:mode.id});assert.equal((await desktop.geometry()).width,mode.width);
 const shot=await desktop.call('screenshot');assert.equal(shot.image.readUInt32BE(16),mode.width);assert.equal(shot.image.readUInt32BE(20),mode.height);
 await assert.rejects(desktop.input(old.id,'click',{x:1,y:1}),/尺寸已变化/);
 const current=await desktop.frame();await desktop.input(current.id,'click',{x:mode.width-2,y:mode.height-2});await settings.confirm(applied.id);
 await settings.change({output:output.id,mode:output.current});await new Promise(r=>setTimeout(r,1800));assert.equal((await desktop.geometry()).width,mode.width);
 await fs.writeFile('.state/display-mode-results-022.json',JSON.stringify({display:':96',initial:output.current,changed:mode.id,actualPixels:[shot.image.readUInt32BE(16),shot.image.readUInt32BE(20)],staleCoordinatesRejected:true,currentCoordinatesAccepted:true,confirmed:true,unconfirmedRestored:true},null,2));console.log('Real display switch, screenshot dimensions, stale-coordinate rejection, confirmation and lost-phone rollback passed');
}finally{try{await settings.serial(()=>settings.restore());await desktop.setDisplayMode(output.id,output.current);}finally{for(const child of children.reverse())child.kill();}}
