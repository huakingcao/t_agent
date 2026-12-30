// Only generated test patterns and pure tones on the owned isolated desktop.
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';
import {loadConfig} from '../src/config.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||process.env.DISPLAY!==':98'||!process.env.PULSE_SERVER)
 throw new Error('Owned display and private audio server required');
const config=await loadConfig();
const owned=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json')));
if(owned.display!==':98')throw new Error('Incorrect isolated display');
process.kill(owned.pid,0);
const state=path.join(config.state,'audio-1.2');
const clip=await fs.readFile(path.join(state,'generated-test.mp4'));
const server=http.createServer((req,res)=>{
 if(req.url==='/test.mp4'){res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':clip.length});res.end(clip);}
 else if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Owned generated audiovisual test</title><body style="background:#111;color:white"><video id="v" controls loop autoplay width="640" src="/test.mp4"></video><script>window.events=[];for(const type of ["play","pause","waiting","stalled","ended","error","emptied","volumechange","ratechange"])v.addEventListener(type,()=>events.push({type,time:performance.now()}));</script>');}
 else{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser,timer;
try{
 browser=await chromium.launch({headless:false,args:['--autoplay-policy=no-user-gesture-required','--window-position=900,200'],env:process.env});
 const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}/`);
 await page.locator('video').evaluate(v=>v.play());
 await page.waitForFunction(()=>v.currentTime>.25&&!v.paused);
 if(process.env.TARS_AUDIO_PAUSED_SOURCE==='true'){
  await page.locator('video').evaluate(v=>v.pause());
  await page.waitForFunction(()=>v.paused);
 }
 let writing=false;
 async function record(){
  if(writing)return;writing=true;
  try{
   const result=await page.evaluate(()=>({time:performance.now(),currentTime:v.currentTime,paused:v.paused,ended:v.ended,
    frames:v.getVideoPlaybackQuality().totalVideoFrames,volume:v.volume,muted:v.muted,playbackRate:v.playbackRate,events:window.events}));
   const file=path.join(state,'desktop-player.json');await fs.writeFile(file+'.tmp',JSON.stringify(result));await fs.rename(file+'.tmp',file);
  }finally{writing=false;}
 }
 await record();timer=setInterval(()=>record().catch(()=>{}),200);
 console.log('Owned generated video/audio is playing; remote connection does not own its lifecycle.');
 await new Promise(resolve=>{for(const signal of ['SIGINT','SIGTERM'])process.once(signal,resolve);});
}finally{
 clearInterval(timer);await browser?.close();await new Promise(resolve=>server.close(resolve));
}
