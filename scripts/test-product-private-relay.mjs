import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
if(process.env.TARS_TEST_ISOLATED_DESKTOP!=='true'||process.env.TARS_AUTHORIZED_TEMPORARY_NODE!=='tars-agent-acceptance-android')throw new Error('Owned isolated desktop and temporary Android authorization required');
const run=promisify(execFile),adb='/home/tars/Android/Sdk/platform-tools/adb',device='emulator-5556',chain='TARS_PRODUCT_RELAY';
const directory=path.join(process.cwd(),'.state','product-private-relay');await fs.mkdir(directory,{recursive:true});
const rules=(binary,args)=>run(adb,['-s',device,'shell','su','0',binary,'-w','5',...args],{timeout:20000});
const created=[],hooks=[];let test;let output='';
try {
 for(const binary of ['iptables','ip6tables']){
  await rules(binary,['-N',chain]);created.push(binary);
  await rules(binary,['-A',chain,'-p','udp','--dport','53','-j','RETURN']);
  await rules(binary,['-A',chain,'-p','udp','-j','DROP']);
  for(const iface of ['eth0','wlan0']){await rules(binary,['-I','OUTPUT','1','-o',iface,'-j',chain]);hooks.push([binary,iface])}
 }
 test=spawn(process.execPath,['scripts/test-product-native-video.mjs'],{env:{...process.env,TARS_TEST_PRODUCT_PRIVATE:'true'},stdio:['ignore','pipe','pipe']});
 for(const stream of [test.stdout,test.stderr])stream.on('data',data=>output+=data);
 const completed=new Promise((resolve,reject)=>{test.once('error',reject);test.once('exit',code=>code===0?resolve():reject(new Error('Private relay product test failed')))});
 completed.catch(()=>{});
 // The receiver must actually be running while the route is sampled.
 await new Promise(resolve=>setTimeout(resolve,8000));
 const route=await run('tailscale',['ping','--c','3','--until-direct=false','100.107.92.73'],{timeout:25000});
 await fs.writeFile(path.join(directory,'route.txt'),route.stdout+route.stderr);
 try{await completed}finally{await fs.writeFile(path.join(directory,'runner.txt'),output);}
 if(!route.stdout.includes('via DERP('))throw new Error('No actual relay route was observed');
 for(const binary of created){const count=await rules(binary,['-L',chain,'-v','-n']);await fs.writeFile(path.join(directory,binary+'-counters.txt'),count.stdout)}
 const receipt=await fs.readFile('.state/product-native-video-private-result.json');await fs.writeFile(path.join(directory,'result.json'),receipt);
 console.log('Product receiver passed actual private DERP route, native source pixels, touch and same-lease mode switching on owned emulator.');
}finally{
 await fs.writeFile(path.join(directory,'runner.txt'),output);
 if(test?.exitCode===null){test.kill();await new Promise(resolve=>test.once('exit',resolve))}
 const failures=[];
 for(const [binary,iface] of hooks.reverse())try{await rules(binary,['-D','OUTPUT','-o',iface,'-j',chain])}catch(error){failures.push(error)}
 for(const binary of created.reverse())for(const action of ['-F','-X'])try{await rules(binary,[action,chain])}catch(error){failures.push(error)}
 if(failures.length)throw new AggregateError(failures,'Owned relay firewall cleanup failed');
}
