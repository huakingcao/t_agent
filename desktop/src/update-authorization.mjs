import {createHash} from 'node:crypto';
import {verifyUpdateManifest} from './update-manifest.mjs';

/** Pure policy for a privileged, serialized caller with protected installed state. */
export function authorizeUpdate(envelope,{policy,previous=null,platform,architecture='x64',now=Date.now()}){
 if(!policy||policy.schema!==1||policy.channel!=='stable'||!Number.isSafeInteger(policy.installedSequence)||policy.installedSequence<0||
  !policy.trustedKeys||typeof policy.trustedKeys!=='object'||Array.isArray(policy.trustedKeys)||!Object.keys(policy.trustedKeys).length)throw new Error('Installed publisher policy is missing or invalid');
 const digest=createHash('sha256').update(envelope).digest('hex');
 if(previous!==null&&(!previous||previous.schema!==1||previous.platform!==platform||previous.architecture!==architecture||previous.channel!==policy.channel||
  !Number.isSafeInteger(previous.sequence)||previous.sequence<1||typeof previous.envelopeSha256!=='string'||!/^[a-f0-9]{64}$/.test(previous.envelopeSha256)))throw new Error('Protected update sequence is invalid');
 const highWater=Math.max(policy.installedSequence,previous?.sequence||0);
 // An interrupted or rejected archive can retry the exact already-authorized
 // envelope. A different release at the same sequence cannot replace it.
 const retry=previous&&previous.sequence>policy.installedSequence&&previous.envelopeSha256===digest;
 const release=verifyUpdateManifest(envelope,{trustedKeys:policy.trustedKeys,platform,architecture,channel:policy.channel,
  currentSequence:retry?highWater-1:highWater,now});
 if(retry&&release.sequence!==previous.sequence)throw new Error('Retry identity differs from the protected sequence');
 return Object.freeze({release,authorization:Object.freeze({schema:1,platform,architecture,channel:policy.channel,sequence:release.sequence,envelopeSha256:digest})});
}
