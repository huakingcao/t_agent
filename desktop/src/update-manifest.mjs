import {createPublicKey,verify} from 'node:crypto';

const LIMIT=16384,DAY=86400000;
function base64(value,size){
 if(typeof value!=='string'||value.length>LIMIT||!value.length||value.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))throw new Error('Invalid release envelope encoding');
 const bytes=Buffer.from(value,'base64');
 if(bytes.toString('base64')!==value||size!==undefined&&bytes.length!==size)throw new Error('Invalid release envelope encoding');
 return bytes;
}

/** Verify exact signed bytes before reading release fields. No download or execution. */
export function verifyUpdateManifest(envelope,{trustedKeys,platform,architecture,channel='stable',currentSequence,now=Date.now()}){
 if(typeof envelope!=='string'||Buffer.byteLength(envelope)>LIMIT)throw new Error('Release envelope exceeds the limit');
 if(!['linux','win32'].includes(platform)||architecture!=='x64'||!Number.isSafeInteger(currentSequence)||currentSequence<0||!Number.isSafeInteger(now))throw new Error('Explicit installed release identity required');
 const outer=JSON.parse(envelope);
 if(!outer||outer.schema!==1||typeof outer.keyId!=='string'||!/^[-a-zA-Z0-9]{1,64}$/.test(outer.keyId)||!Object.hasOwn(trustedKeys||{},outer.keyId))throw new Error('Release publisher is not trusted');
 const payload=base64(outer.payload),signature=base64(outer.signature,64);
 const key=createPublicKey(trustedKeys[outer.keyId]);
 if(key.asymmetricKeyType!=='ed25519'||!verify(null,payload,key,signature))throw new Error('Release signature is invalid');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(payload),release=JSON.parse(text);
 if(!release||release.schema!==1||release.platform!==platform||release.architecture!==architecture||release.channel!==channel)throw new Error('Release targets another installation');
 if(!Number.isSafeInteger(release.sequence)||release.sequence<=currentSequence)throw new Error('Release is not newer than the installed sequence');
 if(typeof release.version!=='string'||!/^\d+\.\d+\.\d+(?:-[-A-Za-z0-9.]+)?$/.test(release.version)||typeof release.sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(release.sourceCommit))throw new Error('Invalid release version identity');
 if(!Number.isSafeInteger(release.issuedAt)||!Number.isSafeInteger(release.expiresAt)||release.issuedAt<0||release.issuedAt>now+300000||release.expiresAt<=now||release.expiresAt<=release.issuedAt||release.expiresAt-release.issuedAt>30*DAY)throw new Error('Release manifest is expired or outside its validity window');
 const artifact=release.artifact;
 if(!artifact||typeof artifact.sha256!=='string'||!/^[a-f0-9]{64}$/.test(artifact.sha256)||!Number.isSafeInteger(artifact.bytes)||artifact.bytes<1||artifact.bytes>1024*1024*1024||typeof artifact.url!=='string')throw new Error('Invalid signed release artifact');
 const url=new URL(artifact.url);
 const prefix='/huakingcao/t_agent/releases/download/',parts=url.pathname.slice(prefix.length).split('/');
 if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search||url.port||url.hostname!=='github.com'||!url.pathname.startsWith(prefix)||parts.length!==2||parts.some(value=>!value)||/%2f|%5c|%00|%0a|%0d/i.test(url.pathname))throw new Error('Release artifact is outside the configured repository');
 // Return only validated fields; extra signed metadata cannot introduce options.
 return Object.freeze({schema:1,keyId:outer.keyId,platform,architecture,channel,sequence:release.sequence,version:release.version,
  sourceCommit:release.sourceCommit,issuedAt:release.issuedAt,expiresAt:release.expiresAt,
  artifact:Object.freeze({url:url.href,bytes:artifact.bytes,sha256:artifact.sha256})});
}
