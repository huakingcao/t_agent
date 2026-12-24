"""Signed updater acceptance on the explicitly owned Windows VM only.
Requires staged test-only files served from .state/windows-vm/transfer :18089.
"""
import os,pathlib,json,time,socket,datetime
if os.environ.get('TARS_TEST_OWNED_WINDOWS_VM')!='true':raise RuntimeError('Explicit owned Windows VM permission required')
import winrm
root=pathlib.Path('.state/windows-vm');password=(root/'administrator-password').read_text().strip()
def ps(code,timeout=30,check=True):
 session=winrm.Session('http://127.0.0.1:15985/wsman',auth=('Administrator',password),transport='ntlm',operation_timeout_sec=timeout,read_timeout_sec=timeout+15)
 result=session.run_ps("$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';if($env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){throw 'Wrong acceptance VM'};"+code)
 if check and result.status_code:raise RuntimeError(result.std_err.decode(errors='replace')[-5000:])
 return result
# Paused QEMU fixtures do not advance Windows wall time. Synchronize this
# explicitly owned fixture to the host before testing signed validity windows.
clock=datetime.datetime.utcnow().isoformat()+'Z'
ps("$before=[DateTime]::UtcNow.ToString('o');Set-Date -Date ([DateTime]::Parse('"+clock+"',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind).ToLocalTime())|Out-Null;@{before=$before;after=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json -Compress")
expected=os.environ.get('TARS_TEST_WINDOWS_SIGNED_FIXTURE_SHA256','')
if len(expected)!=64 or any(c not in '0123456789abcdef' for c in expected):raise RuntimeError('Explicit fixture checksum required')
common=r"""$base='C:\Program Files\TarsAgentAcceptanceDesktop';$state=Join-Path $env:APPDATA 'Tars Agent Acceptance\workstation';$fixture=Join-Path $env:TEMP 'tars-signed-update';$helper='C:\Program Files\TarsAgentSignedUpdateFixture\windows-update.ps1';"""
result=ps(common+r"""New-Item -ItemType Directory -Path $fixture -Force|Out-Null;foreach($name in @('signed-fixture.zip','signed-valid.json','signed-downgrade.json','signed-substituted.json','signed-windows-update.ps1','signed-windows-services.ps1','signed-windows-update-recovery.ps1')){Invoke-WebRequest ('http://10.0.2.2:18089/'+$name) -UseBasicParsing -TimeoutSec 120 -OutFile (Join-Path $fixture $name)};if((Get-FileHash (Join-Path $fixture 'signed-fixture.zip') -Algorithm SHA256).Hash.ToLowerInvariant() -ne 'EXPECTED'){throw 'Fixture archive mismatch'};$protected=Split-Path -Parent $helper;New-Item -ItemType Directory -Path $protected -Force|Out-Null;foreach($name in @('windows-update.ps1','windows-services.ps1','windows-update-recovery.ps1')){Copy-Item (Join-Path $fixture ('signed-'+$name)) (Join-Path $protected $name) -Force};[IO.File]::WriteAllBytes((Join-Path $fixture 'corrupt.zip'),[byte[]](1,2,3));@{identity=(Get-FileHash (Join-Path $state 'access-token') -Algorithm SHA256).Hash;configuration=(Get-FileHash (Join-Path $state 'workstation.json') -Algorithm SHA256).Hash;boot=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress""".replace('EXPECTED',expected),120)
identity=json.loads(result.std_out.decode('utf-8-sig'));report={'fixtureArchiveSha256':expected,'negativeCases':[]}
health=r"""$token=(Get-Content (Join-Path $state 'access-token') -Raw).Trim();if(-not(Invoke-RestMethod 'http://127.0.0.1:3190/control/api/status' -Headers @{Authorization=('Bearer '+$token)} -TimeoutSec 3).ok){throw 'Workstation not authenticated'};@{identity=(Get-FileHash (Join-Path $state 'access-token') -Algorithm SHA256).Hash;configuration=(Get-FileHash (Join-Path $state 'workstation.json') -Algorithm SHA256).Hash}|ConvertTo-Json -Compress"""
def healthy():
 current=json.loads(ps(common+health).std_out.decode('utf-8-sig'))
 if any(current[k]!=identity[k] for k in ['identity','configuration']):raise RuntimeError('Persistent identity or configuration changed')
def update(archive,manifest):return common+"& $helper -InstallDirectory $base -Archive (Join-Path $fixture '"+archive+"') -SignedManifest (Join-Path $fixture '"+manifest+"') -UserStateDirectory $state -InteractiveUser 'TARS-ACCEPTANCE\\Administrator'"
for label,archive,manifest,reason in [
 ('signed-length-mismatch','corrupt.zip','signed-valid.json','length mismatch'),
 ('same-sequence-substitution','signed-fixture.zip','signed-substituted.json','authorization rejected'),
 ('signed-downgrade','signed-fixture.zip','signed-downgrade.json','authorization rejected')]:
 result=ps(update(archive,manifest),timeout=60,check=False);(root/('signed-'+label+'.log')).write_bytes(result.std_out+result.std_err)
 if result.status_code==0 or reason not in result.std_err.decode(errors='replace').lower():raise RuntimeError('Negative case was not correctly rejected: '+label)
 healthy();report['negativeCases'].append(label);print('Passed negative case:',label,flush=True)
# The worker is registered independently of WinRM/UI, exactly as the existing
# interruption harness. Only the external QMP controller cuts power.
worker=r"""$env:TARS_TEST_OWNED_WINDOWS_VM='true';$env:TARS_TEST_UPDATE_CHECKPOINT='new-moved';try{& 'C:\Program Files\TarsAgentSignedUpdateFixture\windows-update.ps1' -InstallDirectory 'C:\Program Files\TarsAgentAcceptanceDesktop' -Archive (Join-Path (Join-Path $env:TEMP 'tars-signed-update') 'signed-fixture.zip') -SignedManifest (Join-Path (Join-Path $env:TEMP 'tars-signed-update') 'signed-valid.json') -UserStateDirectory (Join-Path $env:APPDATA 'Tars Agent Acceptance\workstation') -InteractiveUser 'TARS-ACCEPTANCE\Administrator'}catch{$_|Out-String;exit 1}"""
# Encode only fixed acceptance source, never credentials or model keys.
import base64
encoded=base64.b64encode(worker.encode('utf-16-le')).decode()
ps(common+r"""$checkpoint=Join-Path (Split-Path -Parent $helper) 'tars-update-checkpoint.json';Remove-Item $checkpoint -Force -ErrorAction SilentlyContinue;$action=New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Argument '-NoProfile -NonInteractive -EncodedCommand ENCODED';$principal=New-ScheduledTaskPrincipal -UserId 'TARS-ACCEPTANCE\Administrator' -LogonType Interactive -RunLevel Highest;$settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew;Register-ScheduledTask -TaskName TarsAgentSignedUpdateAcceptance -Action $action -Principal $principal -Settings $settings -Force|Out-Null;Start-ScheduledTask TarsAgentSignedUpdateAcceptance""".replace('ENCODED',encoded))
deadline=time.monotonic()+240
while time.monotonic()<deadline:
 result=ps(common+r"""$checkpoint=Join-Path (Split-Path -Parent $helper) 'tars-update-checkpoint.json';if(Test-Path $checkpoint){Get-Content $checkpoint -Raw}else{'{}'}""")
 value=json.loads(result.std_out.decode('utf-8-sig'))
 if value.get('phase')=='new-moved':break
 time.sleep(2)
else:raise RuntimeError('No signed update interruption checkpoint')
s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM);s.settimeout(5);s.connect(str(root/'qmp.sock'));f=s.makefile('rwb',buffering=0);f.readline()
for request in [{'execute':'qmp_capabilities','id':'cap'},{'execute':'system_reset','id':'reset'}]:
 f.write((json.dumps(request)+'\n').encode())
 while True:
  value=json.loads(f.readline())
  if value.get('id')==request['id']:break
s.close();deadline=time.monotonic()+240
while time.monotonic()<deadline:
 try:
  result=ps(common+r"""if(Test-Path 'C:\Program Files\.tars-agent-update-recovery\journal.json'){throw 'Recovery pending'};if((Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o') -eq 'BOOT'){throw 'No real reboot'};if((Get-Content (Join-Path $base 'resources\tars-service\update-trust.json') -Raw|ConvertFrom-Json).installedSequence -ne 1){throw 'Old installed policy not restored'};""".replace('BOOT',identity['boot'])+health,timeout=30)
  current=json.loads(result.std_out.decode('utf-8-sig'))
  if any(current[k]!=identity[k] for k in ['identity','configuration']):raise RuntimeError('State changed after reset')
  break
 except Exception:
  if time.monotonic()>=deadline:raise
  time.sleep(3)
report['hardResetRollback']=True;print('Passed signed hard-reset rollback',flush=True)
result=ps(update('signed-fixture.zip','signed-valid.json'),timeout=240);(root/'signed-success-after-interruption.log').write_bytes(result.std_out+result.std_err)
healthy();ps(common+r"""if((Get-Content (Join-Path $base 'resources\tars-service\update-trust.json') -Raw|ConvertFrom-Json).installedSequence -ne 2){throw 'New installed policy missing'};Unregister-ScheduledTask TarsAgentSignedUpdateAcceptance -Confirm:$false""")
report['exactManifestRetry']=True;print('Passed exact signed retry and authenticated installation',flush=True)
result=ps(update('signed-fixture.zip','signed-valid.json'),timeout=60,check=False)
if result.status_code==0 or 'authorization rejected' not in result.std_err.decode(errors='replace').lower():raise RuntimeError('Completed signed update was replayed')
healthy();report['completedReplayRejected']=True;report['identityAndConfigurationPreserved']=True
(root/'signed-update-report.json').write_text(json.dumps(report,indent=2));print('Signed Windows update acceptance passed',flush=True)
