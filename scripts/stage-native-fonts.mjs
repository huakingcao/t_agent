import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';import {ROOT} from '../src/config.mjs';
export async function stageNativeFonts(){
 const manifest=JSON.parse(await fs.readFile(path.join(ROOT,'config/native-fonts.json'),'utf8')),cache=path.join(ROOT,'.state/native-fonts'),target=path.join(ROOT,'android/app/src/main/assets/fonts');
 await fs.mkdir(cache,{recursive:true});await fs.mkdir(target,{recursive:true});
 for(const file of manifest.files){
  const stored=path.join(cache,file.name);let bytes=await fs.readFile(stored).catch(()=>null);
  if(!bytes||createHash('sha256').update(bytes).digest('hex')!==file.sha256){
   if(process.env.TARS_ANDROID_OFFLINE==='1')throw new Error('Missing verified offline font: '+file.name);
   const response=await fetch(`${manifest.repository}/${manifest.revision}/Sans/OTC/${file.name}`,{signal:AbortSignal.timeout(180000)});if(!response.ok)throw new Error('Font fetch failed: '+response.status);
   bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>28*1024*1024||createHash('sha256').update(bytes).digest('hex')!==file.sha256)throw new Error('Font checksum mismatch');await fs.writeFile(stored,bytes);
  }
  await fs.writeFile(path.join(target,file.name),bytes);
 }
 let license=await fs.readFile(path.join(cache,'LICENSE')).catch(()=>null);
 if(!license){if(process.env.TARS_ANDROID_OFFLINE==='1')throw new Error('Missing offline font license');const response=await fetch(`${manifest.repository}/${manifest.revision}/Sans/LICENSE`,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error('Font license unavailable');license=Buffer.from(await response.arrayBuffer());await fs.writeFile(path.join(cache,'LICENSE'),license);}
 if(createHash('sha256').update(license).digest('hex')!==manifest.licenseSha256)throw new Error('Font license checksum mismatch');await fs.writeFile(path.join(target,'LICENSE.txt'),license);
}
if(process.argv[1]===fileURLToPath(import.meta.url)){await stageNativeFonts();console.log('Verified CJK native font families staged.');}
