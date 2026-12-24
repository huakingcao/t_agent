import fs from 'node:fs/promises';
import path from 'node:path';
import {createSignedUpdateManifest} from '../desktop/src/update-publisher.mjs';

// The publisher provides an existing offline key. Never generate a release root
// implicitly, print key material, or include it in an artifact or repository.
const [metadataFile,artifact,keyFile,output]=process.argv.slice(2);
if(process.argv.length!==6||[metadataFile,artifact,keyFile,output].some(value=>!path.isAbsolute(value||'')))throw new Error('Usage: sign-desktop-update ABS_METADATA ABS_ARCHIVE ABS_PRIVATE_KEY ABS_OUTPUT');
async function bounded(file,limit){const handle=await fs.open(file,'r');try{
 const info=await handle.stat();if(!info.isFile()||info.size>limit)throw new Error('Publisher input exceeds limit');return await handle.readFile('utf8');
}finally{await handle.close()}}
const request=JSON.parse(await bounded(metadataFile,16384));
const privateKey=await bounded(keyFile,8192);
const result=await createSignedUpdateManifest({release:request.release,artifact,privateKey,keyId:request.keyId});
const file=await fs.open(output,'wx',0o644);
try{await file.writeFile(result.envelope+'\n');await file.sync()}finally{await file.close()}
console.log(JSON.stringify({output,platform:result.release.platform,sequence:result.release.sequence,sourceCommit:result.release.sourceCommit,sha256:result.release.artifact.sha256}));
