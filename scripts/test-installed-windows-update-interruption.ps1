param(
 [Parameter(Mandatory=$true)][ValidateSet('Prepare','Verify')][string]$Action,
 [Parameter(Mandatory=$true)][ValidateSet('staging','services-stopped','old-moved','new-moved','committed')][string]$Phase,
 [Parameter(Mandatory=$true)][string]$UpdateScript,
 [Parameter(Mandatory=$true)][string]$GoodArchive,
 [ValidateSet('hard-reset','process-death')][string]$Fault='hard-reset'
)
$ErrorActionPreference='Stop'
if($env:TARS_TEST_OWNED_WINDOWS_VM -ne 'true' -or $env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){throw 'An explicitly owned Windows acceptance VM is required'}
$installation='C:\Program Files\TarsAgentAcceptanceDesktop'
$state=Join-Path $env:APPDATA 'Tars Agent Acceptance\workstation'
$identity=Join-Path $state 'access-token'
$configuration=Join-Path $state 'workstation.json'
$root=Join-Path $env:TEMP 'tars-update-current-source'
$checkpoint=Join-Path $root 'tars-update-checkpoint.json'
$receipt=Join-Path $root ('interruption-'+$Phase+'.json')
$versionMarker=Join-Path $installation 'owned-previous-version-marker.txt'
function Get-OwnedBootIdentity {
 # This VM preserves BootEnvironmentInformation's GUID across QMP warm reset.
 # Use two persistent kernel-boot observations, independent of wall-clock steps.
 $boot=Get-WinEvent -FilterHashtable @{LogName='System';Id=12;ProviderName='Microsoft-Windows-Kernel-General'} -MaxEvents 1
 $counter=(Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters').BootId
 if(-not $boot.RecordId -or $null -eq $counter){throw 'Cannot establish owned Windows boot identity'}
 [pscustomobject]@{eventRecordId=[long]$boot.RecordId;counter=[long]$counter}
}
function Write-OwnedReceipt([string]$Path,[string]$Value){
 $file=[IO.File]::Open($Path,[IO.FileMode]::Create,[IO.FileAccess]::Write,[IO.FileShare]::Read)
 try{$bytes=(New-Object Text.UTF8Encoding($false)).GetBytes($Value);$file.Write($bytes,0,$bytes.Length);$file.Flush($true)}finally{$file.Dispose()}
}
function Ready {
 try{
  $token=(Get-Content -LiteralPath $identity -Raw).Trim()
  (Invoke-RestMethod 'http://127.0.0.1:3190/control/api/status' -Headers @{Authorization=('Bearer '+$token)} -TimeoutSec 2).ok -eq $true
 }catch{$false}
}
if($Action -eq 'Prepare'){
 if(-not(Ready)){throw 'Pre-interruption workstation is not authenticated/ready'}
 $hash=(Get-FileHash -LiteralPath $identity -Algorithm SHA256).Hash
 Write-OwnedReceipt $versionMarker 'Owned previous-version marker for abrupt-reset acceptance'
 Write-OwnedReceipt $receipt (@{identityHash=$hash;configHash=(Get-FileHash -LiteralPath $configuration -Algorithm SHA256).Hash;phase=$Phase;bootIdentity=(Get-OwnedBootIdentity);boot=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress)
 if(Test-Path -LiteralPath $checkpoint){Remove-Item -LiteralPath $checkpoint -Force}
 $worker=Join-Path $root 'run-interrupted-update.ps1'
 $source=@'
param([string]$Phase,[string]$UpdateScript,[string]$GoodArchive)
$ErrorActionPreference='Stop'
if($env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){throw 'Owned guest required'}
$env:TARS_TEST_OWNED_WINDOWS_VM='true';$env:TARS_TEST_UPDATE_CHECKPOINT=$Phase
try{
 & $UpdateScript -InstallDirectory 'C:\Program Files\TarsAgentAcceptanceDesktop' -Archive $GoodArchive -ArchiveSha256 (Get-FileHash -LiteralPath $GoodArchive -Algorithm SHA256).Hash -UserStateDirectory (Join-Path $env:APPDATA 'Tars Agent Acceptance\workstation') -InteractiveUser 'TARS-ACCEPTANCE\Administrator' *>&1|Out-File -LiteralPath (Join-Path (Split-Path -Parent $UpdateScript) 'interrupted-worker.log') -Append
}catch{$_|Out-String|Out-File -LiteralPath (Join-Path (Split-Path -Parent $UpdateScript) 'interrupted-worker.log') -Append;exit 1}
'@
 [IO.File]::WriteAllText($worker,$source)
 $arguments='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$worker+'" -Phase "'+$Phase+'" -UpdateScript "'+$UpdateScript+'" -GoodArchive "'+$GoodArchive+'"'
 $taskName='TarsAgentUpdateInterruptionAcceptance'
 $existing=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
 if($existing -and (@($existing.Actions).Count -ne 1 -or $existing.Actions[0].Arguments -notlike ('*"'+$worker+'"*'))){throw 'Acceptance task name is already in use'}
 $actionObject=New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -Argument $arguments -WorkingDirectory $root
 $principal=New-ScheduledTaskPrincipal -UserId 'TARS-ACCEPTANCE\Administrator' -LogonType Interactive -RunLevel Highest
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
 Register-ScheduledTask -TaskName $taskName -Action $actionObject -Principal $principal -Settings $settings -Force|Out-Null
 Start-ScheduledTask $taskName
 [pscustomobject]@{Started=$true;Phase=$Phase;OwnedScheduledWorker=$true;HelperSha256=(Get-FileHash -LiteralPath $UpdateScript -Algorithm SHA256).Hash;RecoveryHelperSha256=(Get-FileHash -LiteralPath (Join-Path (Split-Path -Parent $UpdateScript) 'windows-update-recovery.ps1') -Algorithm SHA256).Hash;ArchiveSha256=(Get-FileHash -LiteralPath $GoodArchive -Algorithm SHA256).Hash}|ConvertTo-Json -Compress
 return
}
$before=Get-Content -LiteralPath $receipt -Raw|ConvertFrom-Json
$boot=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString('o')
$bootIdentity=Get-OwnedBootIdentity
$sameBoot=($before.bootIdentity.eventRecordId -eq $bootIdentity.eventRecordId -and $before.bootIdentity.counter -eq $bootIdentity.counter)
$bothChanged=($before.bootIdentity.eventRecordId -ne $bootIdentity.eventRecordId -and $before.bootIdentity.counter -ne $bootIdentity.counter)
if($Fault -eq 'hard-reset' -and -not $bothChanged){throw 'Acceptance requires an actual external abrupt guest reset'}
if($Fault -eq 'process-death' -and -not $sameBoot){throw 'Process recovery must complete without reboot'}
$recoveryWait=[Diagnostics.Stopwatch]::StartNew()
$journal='C:\Program Files\.tars-agent-update-recovery\journal.json'
# Windows can synchronize its wall clock immediately after reboot. The recovery
# allowance must not shrink or grow when that happens.
while($recoveryWait.Elapsed.TotalSeconds -lt 180){
 if(-not(Test-Path -LiteralPath $journal) -and (Ready)){break}
 Start-Sleep -Milliseconds 500
}
if(Test-Path -LiteralPath $journal){throw 'Interrupted update recovery did not complete'}
if(-not(Ready)){throw 'Recovered workstation is not authenticated/ready'}
if((Get-FileHash -LiteralPath $identity -Algorithm SHA256).Hash -ne $before.identityHash){throw 'Abrupt update reset changed persistent identity'}
if((Get-FileHash -LiteralPath $configuration -Algorithm SHA256).Hash -ne $before.configHash){throw 'Abrupt update reset changed persistent workstation configuration'}
if((Get-Service TarsAgentNetwork).Status -ne 'Running'){throw 'Recovered network service is not running'}
$keptOld=Test-Path -LiteralPath $versionMarker
if($Phase -eq 'committed' -and $keptOld){throw 'Committed update was incorrectly rolled back'}
if($Phase -ne 'committed' -and -not $keptOld){throw 'Incomplete update did not restore the previous version'}
if(Get-ScheduledTask TarsAgentUpdateRecovery -ErrorAction SilentlyContinue){throw 'Completed recovery left its startup task registered'}
$transaction=(Get-Content -LiteralPath $checkpoint -Raw|ConvertFrom-Json).transaction
if($transaction -notmatch '^[a-f0-9]{32}$'){throw 'Invalid owned update checkpoint transaction'}
foreach($prefix in @('.tars-update-','.tars-previous-')){
 if(Test-Path -LiteralPath (Join-Path (Split-Path -Parent $installation) ($prefix+$transaction))){throw 'Recovered update leaked its transaction tree'}
}

if($keptOld){Remove-Item -LiteralPath $versionMarker -Force}
$workerTask=Get-ScheduledTask -TaskName 'TarsAgentUpdateInterruptionAcceptance' -ErrorAction SilentlyContinue
if($workerTask){Unregister-ScheduledTask -TaskName 'TarsAgentUpdateInterruptionAcceptance' -Confirm:$false}
[pscustomobject]@{Phase=$Phase;Fault=$Fault;BootIdentity=$bootIdentity;ActualGuestReboot=$bothChanged;AuthenticatedReady=$true;NetworkRunning=$true;IdentityPreserved=$true;ConfigurationPreserved=$true;PreviousVersionRestored=$keptOld;CommittedVersionKept=($Phase -eq 'committed');RecoveryTaskCleaned=$true;TransactionTreesCleaned=$true}|ConvertTo-Json -Compress
