import path from 'node:path';
import {randomBytes} from 'node:crypto';

const literal=value=>"'"+value.replaceAll("'","''")+"'";
const encoded=value=>Buffer.from(value,'utf16le').toString('base64');

/** UAC authorizes registration; SYSTEM owns the updater outside the retiring UI's process tree. */
export function windowsUpdateHandoff({installation,archive,manifest,state,owner,programFiles,systemRoot}){
 for(const value of [installation,archive,manifest,state,programFiles,systemRoot]){
  if(typeof value!=='string'||value.length>2048||! /^[A-Za-z]:\\/.test(value)||path.win32.normalize(value)!==value||/[\x00-\x1f"]/.test(value)||value.slice(2).includes(':'))throw new Error('Invalid Windows update handoff path');
 }
 if(path.win32.dirname(installation).toLowerCase()!==programFiles.toLowerCase()||path.win32.basename(installation).startsWith('.')||
  !/^S-1-5-(?:\d+-)*\d+$/.test(owner||'')||owner==='S-1-5-18'||
  state.toLowerCase()===installation.toLowerCase()||state.toLowerCase().startsWith(installation.toLowerCase()+'\\'))throw new Error('Managed Windows installation identity required');
 const task='TarsAgentUpdate-'+randomBytes(12).toString('hex');
 const helper=path.win32.join(installation,'resources','tars-install','windows-update-handoff.ps1');
 const powershell=path.win32.join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const payload=`$ErrorActionPreference='Stop'; & ${literal(helper)} -InstallDirectory ${literal(installation)} -Archive ${literal(archive)} -SignedManifest ${literal(manifest)} -UserStateDirectory ${literal(state)} -OwnerSid ${literal(owner)} -TaskName ${literal(task)}; if(!$?){exit 1}`;
 const launch=`$ErrorActionPreference='Stop'; try{$child=Start-Process -FilePath ${literal(powershell)} -Verb RunAs -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',${literal(encoded(payload))}) -Wait -PassThru}catch{$failure=$_.Exception;while($failure.InnerException){$failure=$failure.InnerException};if($failure -is [ComponentModel.Win32Exception] -and $failure.NativeErrorCode -eq 1223){@{cancelled=$true}|ConvertTo-Json -Compress;exit 0};throw}; if($child.ExitCode -ne 0){throw '系统更新授权或交接失败，已准备的更新仍保留'}; @{scheduled=$true;task=${literal(task)}}|ConvertTo-Json -Compress`;
 const command=encoded(launch);
 if(command.length>24000)throw new Error('Windows update handoff exceeds command-line bounds');
 return Object.freeze({task,command:powershell,args:Object.freeze(['-NoProfile','-NonInteractive','-EncodedCommand',command])});
}

export function windowsUpdateReceiptPath(programData,task){
 if(!/^[A-Za-z]:\\/.test(programData||'')||path.win32.normalize(programData)!==programData||/[\r\n\0"]/.test(programData)||
  !/^TarsAgentUpdate-[a-f0-9]{24}$/.test(task||''))throw new Error('Invalid update receipt identity');
 return path.win32.join(programData,'TarsAgent','UpdateHandoffs',task+'.json');
}

export function parseWindowsUpdateReceipt(text,task){
 if(typeof text!=='string'||Buffer.byteLength(text)>4096)throw new Error('Update receipt exceeds limit');
 const value=JSON.parse(text);
 if(value.schema!==1||value.task!==task||!['queued','installing','completed','failed'].includes(value.phase)||
  typeof value.message!=='string'||value.message.length>512)throw new Error('Invalid system update receipt');
 return {phase:value.phase,message:value.message};
}
