import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

// Only the explicitly authorized disposable emulator; never changes the host firewall.
if(process.env.TARS_AUTHORIZED_TEMPORARY_NODE!=='tars-agent-acceptance-android')throw new Error('Temporary Android node authorization required');
const root=process.cwd(),adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5556';
const out=path.join(root,'.state','embedded-relay-poc');
await fs.mkdir(out,{recursive:true});
async function run(command,args,timeout=180000){return new Promise((resolve,reject)=>{
 const child=spawn(command,args,{cwd:root,stdio:['ignore','pipe','pipe']});let output='';
 for(const stream of [child.stdout,child.stderr])stream.on('data',value=>{if(output.length<4*1024*1024)output+=value});
 const timer=setTimeout(()=>child.kill('SIGKILL'),timeout);
 child.on('error',error=>{clearTimeout(timer);reject(error)});
 child.on('close',code=>{clearTimeout(timer);code===0?resolve(output):reject(new Error(`${command} failed (${code}): ${output.slice(-1500)}`))});
});}
const invoke=args=>run(adb,['-s',device,...args]);
const rule=(binary,args)=>invoke(['shell','su','0',binary,...args]);
const chain='TARS_POC_RELAY';const created=[],hooks=[];
try{
 for(const binary of ['iptables','ip6tables']){
  await rule(binary,['-N',chain]);created.push(binary);
  await rule(binary,['-A',chain,'-p','udp','--dport','53','-j','RETURN']);
  await rule(binary,['-A',chain,'-p','udp','-j','DROP']);
  for(const iface of ['eth0','wlan0']){
   await rule(binary,['-I','OUTPUT','1','-o',iface,'-j',chain]);hooks.push([binary,iface]);
  }
 }
 const instrument=invoke(['shell','am','instrument','-w','-e','authorizedTemporaryNode','tars-agent-acceptance-android',
  '-e','mediaEndpoint','https://tars-system-product-name.tail83106a.ts.net:8443',
  '-e','mediaHost','100.100.168.73','-e','mediaUdpPort','3105','-e','class','com.tars.agent.mobile.MediaPocTest',
  'com.tars.agentremote.test/androidx.test.runner.AndroidJUnitRunner']);
 // Sample actual Tailscale route while video is being received, not merely a remembered Relay field.
 await new Promise(resolve=>setTimeout(resolve,5000));
 const ping=await run('tailscale',['ping','--c','3','--until-direct=false','100.107.92.73'],25000);
 await fs.writeFile(path.join(out,'route.txt'),ping);
 const result=await instrument;
 await fs.writeFile(path.join(out,'instrumentation.txt'),result);
 if(!result.includes('OK (3 tests)'))throw new Error('Private relay media/fingerprint/compositor tests failed');
 if(!ping.includes('via DERP(')||ping.includes(' via 192.')||ping.includes(' via 10.'))throw new Error('Actual relay path not established');
 for(const binary of created)await fs.writeFile(path.join(out,`${binary}-counters.txt`),await rule(binary,['-L',chain,'-v','-n']));
 await invoke(['pull','/sdcard/Android/data/com.tars.agentremote/files/media-poc-surface.png',path.join(out,'compositor.png')]);
 await fs.writeFile(path.join(out,'result.json'),JSON.stringify({tests:3,actualRoute:ping.trim(),
  directUdpBlockedOn:'owned Android emulator eth0/wlan0 IPv4+IPv6; DNS preserved',
  verifiedTls:true,codec:'H264',productAcceptance:false},null,2)+'\n');
 console.log('Disposable Android VPN relay PoC passed; full product acceptance remains pending.');
}finally{
 for(const [binary,iface] of hooks.reverse())await rule(binary,['-D','OUTPUT','-o',iface,'-j',chain]);
 for(const binary of created.reverse()){await rule(binary,['-F',chain]);await rule(binary,['-X',chain]);}
}
