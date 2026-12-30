// Isolated product gateway. Never touches the user's desktop or original Codex tasks.
import fs from 'node:fs/promises';
import path from 'node:path';
import {loadConfig,ROOT} from '../src/config.mjs';
import {createApp} from '../src/server.mjs';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true')throw new Error('Owned isolated desktop required');
const config=await loadConfig();
const fixture=JSON.parse(await fs.readFile(path.join(config.state,'isolated-desktop-target.json'),'utf8'));
if(fixture.display!==':98')throw new Error('Owned display required');
process.kill(fixture.pid,0);
const state=await fs.mkdtemp(path.join(config.state,'product-media-'));
const app=await createApp({...config,state,desktopDisplay:':98',desktopXauthority:null,vncPort:5909,
 ...(process.env.TARS_TEST_PRODUCT_PRIVATE==='true'?{mediaPrivateIp:'100.100.168.73'}:{}),
 mediaPython:path.join(ROOT,'.state/media-python/bin/python'),mediaAudioEnabled:process.env.PULSE_SERVER==='unix:'+path.join(ROOT,'.state/audio-1.2/pulse/pulse.sock'),mediaTestIsolated:true});
// Isolating desktop pixels does not authorize capturing the user's audio.
// Video-only fixtures explicitly decline audio unless the private server is set.
const audioServer='unix:'+path.join(ROOT,'.state/audio-1.2/pulse/pulse.sock');
if(process.env.PULSE_SERVER!==audioServer){
 const videoOnlyOffer=app.media.offer.bind(app.media);
 app.media.offer=(lease,body,current)=>videoOnlyOffer(lease,{...body,audio:false,audioEnabled:false},current);
}
if(process.env.TARS_TEST_MEDIA_FAULT==='fingerprint'){
 const offer=app.media.offer.bind(app.media);
 app.media.offer=async(...args)=>{const result=await offer(...args);return {...result,sdp:result.sdp.replace(/^(a=fingerprint:[^ ]+ )([A-Fa-f0-9:]+)$/gm,(_,prefix,value)=>prefix+value.replace(/[A-Fa-f0-9]/g,'0'))}}
}
await new Promise(resolve=>app.server.listen(3106,'127.0.0.1',resolve));
console.log('Isolated product media gateway ready on loopback3106, display :98.');
let closed=false;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,async()=>{
 if(closed)return;closed=true;await app.close();await fs.rm(state,{recursive:true,force:true});process.exit();
});
