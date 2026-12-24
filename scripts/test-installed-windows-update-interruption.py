"""External interruption controller for the disposable Windows VM only.
Stage current install scripts and PS acceptance helper in the owned HTTP transfer
folder before running. The archive is a separately checksummed test fixture.
"""
import os
if os.environ.get('TARS_TEST_OWNED_WINDOWS_VM')!='true':raise RuntimeError('Explicit owned Windows VM permission required')
fault=os.environ.get('TARS_TEST_UPDATE_FAULT','hard-reset')
if fault not in ['hard-reset','process-death']:raise RuntimeError('Unknown update fault')
phases=os.environ.get('TARS_TEST_UPDATE_PHASES','staging,services-stopped,old-moved,new-moved,committed').split(',')
if not phases or any(p not in ['staging','services-stopped','old-moved','new-moved','committed'] for p in phases):raise RuntimeError('Unknown checkpoint')
checksum=os.environ.get('TARS_TEST_WINDOWS_ARCHIVE_SHA256','')
if len(checksum)!=64 or any(c not in '0123456789abcdef' for c in checksum):raise RuntimeError('Explicit fixture checksum required')
import json,time,socket,sys
from pathlib import Path
import winrm
root=Path('.state/windows-vm')
evidence=root/('update-'+fault+'-'+time.strftime('%Y%m%dT%H%M%S'));evidence.mkdir()
password=(root/'administrator-password').read_text().strip()
def ps(code,timeout=30):
 s=winrm.Session('http://127.0.0.1:15985/wsman',auth=('Administrator',password),transport='ntlm',operation_timeout_sec=timeout,read_timeout_sec=timeout+10)
 return s.run_ps("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$env:TARS_TEST_OWNED_WINDOWS_VM='true';if($env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){throw 'Owned guest required'};"+code)
def reset(phase):
 s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.settimeout(5);s.connect(str(root/'qmp.sock'));f=s.makefile('rwb',buffering=0)
 f.readline();f.write(b'{"execute":"qmp_capabilities"}\n');f.readline();f.write(b'{"execute":"system_reset","id":"owned-update-reset"}\n')
 for _ in range(10):
  obj=json.loads(f.readline())
  if obj.get('id')=='owned-update-reset':
   (evidence/('interruption-'+phase+'-reset.json')).write_text(json.dumps(obj));s.close();return
 raise RuntimeError('No QMP reset acknowledgement')
print('Downloading verified owned durable acceptance package',flush=True)
result=ps(r"""$root=Join-Path $env:TEMP 'tars-update-current-source';$file=Join-Path $root 'good-durable.zip';Invoke-WebRequest http://10.0.2.2:18089/desktop-durable-acceptance-variant.zip -UseBasicParsing -TimeoutSec 120 -OutFile $file;if((Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant() -ne 'CHECKSUM'){throw 'Owned durable archive checksum mismatch'};'Owned acceptance package verified'""".replace('CHECKSUM',checksum))
(evidence/'durable-package-transfer.log').write_bytes(result.std_out+result.std_err)
if result.status_code:raise RuntimeError('Owned durable package transfer failed')
for phase in phases:
 print('Preparing '+fault+' case:',phase,flush=True)
 code=r'''$root=Join-Path $env:TEMP 'tars-update-current-source';$test=Join-Path $root 'test-installed-windows-update-interruption.ps1';Invoke-WebRequest http://10.0.2.2:18089/current-windows-update-recovery.ps1 -UseBasicParsing -OutFile (Join-Path $root 'windows-update-recovery.ps1');Invoke-WebRequest http://10.0.2.2:18089/current-windows-services.ps1 -UseBasicParsing -OutFile (Join-Path $root 'windows-services.ps1');Invoke-WebRequest http://10.0.2.2:18089/current-windows-update.ps1 -UseBasicParsing -OutFile (Join-Path $root 'windows-update.ps1');Invoke-WebRequest http://10.0.2.2:18089/test-installed-windows-update-interruption.ps1 -UseBasicParsing -OutFile $test;& $test -Action Prepare -Phase 'PHASE' -UpdateScript (Join-Path $root 'windows-update.ps1') -GoodArchive (Join-Path $root 'good-durable.zip')'''.replace('PHASE',phase)
 result=ps(code);(evidence/('interruption-'+phase+'-prepare.log')).write_bytes(result.std_out+result.std_err)
 if result.status_code: print('Preparation failed:',phase,flush=True);sys.exit(1)
 deadline=time.monotonic()+150;matched=False
 while time.monotonic()<deadline:
  result=ps(r'''$file=Join-Path (Join-Path $env:TEMP 'tars-update-current-source') 'tars-update-checkpoint.json';if(Test-Path $file){$x=Get-Content $file -Raw|ConvertFrom-Json;$worker=Get-CimInstance Win32_Process -Filter ('ProcessId='+$x.process);$x|Add-Member -NotePropertyName workerRunning -NotePropertyValue ([bool]($worker -and $worker.CommandLine.Contains('run-interrupted-update.ps1')));$x|ConvertTo-Json -Compress}else{'{}'}''',20)
  if result.status_code: print('Checkpoint read failed:',phase,flush=True);sys.exit(1)
  item=json.loads(result.std_out.decode('utf-8-sig'))
  if item.get('phase')==phase and item.get('workerRunning'):
   (evidence/('interruption-'+phase+'-checkpoint.json')).write_text(json.dumps(item));matched=True;break
  time.sleep(2)
 if not matched: print('Checkpoint timed out:',phase,flush=True);sys.exit(1)
 if fault=='hard-reset':reset(phase)
 else:
  pid=item.get('process')
  if not isinstance(pid,int) or pid<2:raise RuntimeError('Invalid owned checkpoint PID')
  kill=r'''$root=Join-Path $env:TEMP 'tars-update-current-source';$worker=Get-CimInstance Win32_Process -Filter 'ProcessId=PID';if(-not $worker -or -not $worker.CommandLine.Contains(('"'+(Join-Path $root 'run-interrupted-update.ps1')+'"')) -or -not $worker.CommandLine.Contains('-Phase "PHASE"')){throw 'Checkpoint PID does not match the owned worker'};Stop-Process -Id $worker.ProcessId -Force'''.replace('PID',str(pid)).replace('PHASE',phase)
  result=ps(kill)
  (evidence/('interruption-'+phase+'-kill.log')).write_bytes(result.std_out+result.std_err)
  if result.status_code:raise RuntimeError('Could not terminate owned update worker')
 print('Injected '+fault+' at verified checkpoint:',phase,flush=True)
 deadline=time.monotonic()+150
 while time.monotonic()<deadline:
  try:
   result=ps(r'''$root=Join-Path $env:TEMP 'tars-update-current-source';& (Join-Path $root 'test-installed-windows-update-interruption.ps1') -Action Verify -Fault 'FAULT' -Phase 'PHASE' -UpdateScript (Join-Path $root 'windows-update.ps1') -GoodArchive (Join-Path $root 'good-durable.zip')'''.replace('PHASE',phase).replace('FAULT',fault),210)
   (evidence/('interruption-'+phase+'-verify.log')).write_bytes(result.std_out+result.std_err)
   if result.status_code: print('Recovery verification failed:',phase,flush=True);sys.exit(1)
   print(result.std_out.decode('utf-8-sig').strip(),flush=True);break
  except Exception as error:
   if time.monotonic()>=deadline: print('Guest did not return:',type(error).__name__,flush=True);sys.exit(1)
   time.sleep(3)
print('Selected owned update interruption cases passed',flush=True)
