import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash,createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {verifyUpdateManifest} from './update-manifest.mjs';

/** Publisher-side operation. Private key is never returned or copied to release metadata. */
export async function createSignedUpdateManifest({release,artifact,privateKey,keyId,now=Date.now()}){
 const key=createPrivateKey(privateKey);
 if(key.asymmetricKeyType!=='ed25519')throw new Error('Ed25519 release publisher key required');
 if(!Number.isSafeInteger(release?.sequence)||release.sequence<1)throw new Error('Positive release sequence required');
 const input=await fs.open(artifact,constants.O_RDONLY|(constants.O_NONBLOCK||0)|(constants.O_NOFOLLOW||0));
 let sha256,bytes=0;
 try{
  const before=await input.stat();
  if(!before.isFile()||before.size<1||before.size>1024*1024*1024)throw new Error('Release artifact must be a bounded regular file');
  const hash=createHash('sha256'),buffer=Buffer.alloc(1024*1024);
  for(;;){const result=await input.read(buffer,0,buffer.length,null);if(!result.bytesRead)break;
   bytes+=result.bytesRead;if(bytes>1024*1024*1024)throw new Error('Release artifact exceeds its size limit');
   hash.update(buffer.subarray(0,result.bytesRead));
  }
  const after=await input.stat();
  if(bytes!==before.size||before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs)throw new Error('Release artifact changed while signing');
  sha256=hash.digest('hex');
 }finally{await input.close()}
 const metadata={...release,artifact:{url:release.artifact?.url,bytes,sha256}};
 const payload=Buffer.from(JSON.stringify(metadata));
 const envelope=JSON.stringify({schema:1,keyId,payload:payload.toString('base64'),signature:sign(null,payload,key).toString('base64')});
 // The publisher uses exactly the client policy before producing distributable metadata.
 const verified=verifyUpdateManifest(envelope,{trustedKeys:{[keyId]:createPublicKey(key).export({type:'spki',format:'pem'})},
  platform:release.platform,architecture:release.architecture,channel:release.channel,currentSequence:release.sequence-1,now});
 return Object.freeze({envelope,release:verified});
}
