import path from 'node:path';
import {randomBytes} from 'node:crypto';

/** Argument-only handoff; the existing protected helper independently authorizes the release. */
export function linuxUpdateHandoff({installation,archive,manifest,owner,ownerHome,display,xauthority,state}){
 if(path.posix.dirname(installation||'')!=='/opt/tars-agent'||path.posix.basename(installation).startsWith('.')||
  !Number.isInteger(owner)||owner<1||!/^:\d+(?:\.\d+)?$/.test(display||''))throw new Error('Managed Linux installation identity required');
 for(const value of [installation,archive,manifest,ownerHome,xauthority,state]){
  if(typeof value!=='string'||!path.posix.isAbsolute(value)||path.posix.normalize(value)!==value||/[\r\n\0]/.test(value))throw new Error('Invalid update handoff path');
 }
 if(ownerHome==='/'||!state.startsWith(ownerHome+'/')||!xauthority.startsWith(ownerHome+'/')&&!xauthority.startsWith('/run/user/'+owner+'/'))throw new Error('Update user state escapes its owner');
 const unit='tars-agent-update-'+randomBytes(12).toString('hex');
 return Object.freeze({unit,command:'/usr/bin/pkexec',args:Object.freeze(['/usr/bin/systemd-run','--unit='+unit,'--no-block','--property=Type=exec','--property=RuntimeMaxSec=900','--property=OnFailure=tars-agent-update-recovery.service',
  '--setenv=ELECTRON_RUN_AS_NODE=1',path.posix.join(installation,'tars-agent-desktop'),path.posix.join(installation,'resources/tars-install/linux-update.mjs'),
  'update-signed',installation,archive,manifest,String(owner),ownerHome,display,xauthority,state])});
}
