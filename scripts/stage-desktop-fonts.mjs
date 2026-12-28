import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';
import {ROOT} from '../src/config.mjs';
const pin=JSON.parse(await fs.readFile(path.join(ROOT,'config/desktop-fonts.json')));
const cache=path.join(ROOT,'.state/desktop-fonts'),target=path.join(ROOT,'desktop/ui/fonts');
await fs.mkdir(cache,{recursive:true});await fs.mkdir(target,{recursive:true});
const entries=[...pin.files.map(file=>({...file,url:`${pin.repository}/${pin.revision}/Sans/OTF/SimplifiedChinese/${file.name}`})),
 {name:'LICENSE.txt',sha256:pin.licenseSha256,url:`${pin.repository}/${pin.revision}/Sans/LICENSE`}];
for(const entry of entries){
 let bytes=await fs.readFile(path.join(cache,entry.name)).catch(()=>null);
 const valid=b=>b&&createHash('sha256').update(b).digest('hex')===entry.sha256;
 if(!valid(bytes)){
  if(process.env.TARS_ANDROID_OFFLINE==='1')throw Error('Missing verified desktop font '+entry.name);
  const r=await fetch(entry.url,{signal:AbortSignal.timeout(180000)});if(!r.ok)throw Error('Desktop font fetch failed '+r.status);
  bytes=Buffer.from(await r.arrayBuffer());if(bytes.length>20*1024*1024||!valid(bytes))throw Error('Desktop font integrity failed '+entry.name);
  await fs.writeFile(path.join(cache,entry.name),bytes);
 }
 await fs.writeFile(path.join(target,entry.name),bytes);
}
console.log('Verified offline desktop Chinese fonts and license staged.');
