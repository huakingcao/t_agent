param([switch]$FunctionsOnly,[string]$RecoveryDirectory)
$ErrorActionPreference='Stop'

function Assert-TarsProtectedDirectory([string]$Directory){
 $item=Get-Item -LiteralPath $Directory
 if(-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Update recovery location must be a real protected directory'}
 $write=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
 foreach($rule in (Get-Acl -LiteralPath $Directory).GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
  if($rule.AccessControlType -eq 'Allow' -and ($rule.FileSystemRights -band $write) -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544','S-1-3-0','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')){throw 'Update recovery location permits unprivileged modification'}
 }
}
function Write-TarsUpdateJournal([string]$Directory,$Journal){
 if(-not ('TarsAgent.UpdateJournal' -as [type])){
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace TarsAgent { public static class UpdateJournal {
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
 public static extern bool MoveFileEx(string oldName,string newName,int flags);
}}
'@
 }
 $temporary=Join-Path $Directory ('journal-'+[Guid]::NewGuid().ToString('N')+'.tmp')
 $file=$null
 try{
  $bytes=(New-Object Text.UTF8Encoding($false)).GetBytes(($Journal|ConvertTo-Json -Compress -Depth 5))
  $file=[IO.File]::Open($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $file.Write($bytes,0,$bytes.Length);$file.Flush($true);$file.Dispose();$file=$null
  # Replace atomically and request the filesystem's write-through rename.
  if(-not [TarsAgent.UpdateJournal]::MoveFileEx($temporary,(Join-Path $Directory 'journal.json'),9)){throw 'Cannot commit durable update journal'}
 }finally{if($file){$file.Dispose()};if(Test-Path -LiteralPath $temporary){Remove-Item -LiteralPath $temporary -Force}}
}
function Read-TarsUpdateJournal([string]$Directory){
 Assert-TarsProtectedDirectory $Directory
 $entry=Get-Item -LiteralPath (Join-Path $Directory 'journal.json')
 if($entry.Length -gt 16384 -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Invalid recovery journal file'}
 $journal=Get-Content -LiteralPath $entry.FullName -Raw|ConvertFrom-Json
 if($journal.schema -ne 1 -or $journal.transaction -notmatch '^[a-f0-9]{32}$' -or $journal.identityHash -notmatch '^[A-Fa-f0-9]{64}$' -or $journal.phase -notin @('staging','prepared','committed')){throw 'Invalid recovery journal'}
 foreach($value in @($journal.installation,$journal.state,$journal.owner)){
  if(-not($value -is [string]) -or -not $value -or $value -match '[\x00-\x1f"]'){throw 'Invalid recovery journal identity'}
 }
 $parent=Split-Path -Parent $Directory
 $installation=[IO.Path]::GetFullPath($journal.installation).TrimEnd('\')
 if(-not [IO.Path]::IsPathRooted($journal.installation) -or $journal.installation -ne $installation -or (Split-Path -Parent $installation) -ne $parent){throw 'Recovery installation escapes its protected parent'}
 $programFiles=[IO.Path]::GetFullPath([Environment]::GetFolderPath('ProgramFiles')).TrimEnd('\')+'\'
 if(-not $installation.StartsWith($programFiles,[StringComparison]::OrdinalIgnoreCase)){throw 'Recovery installation is outside Program Files'}
 $state=[IO.Path]::GetFullPath($journal.state).TrimEnd('\')
 if(-not [IO.Path]::IsPathRooted($journal.state) -or $state.Equals($installation,[StringComparison]::OrdinalIgnoreCase) -or $state.StartsWith($installation+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Recovery state overlaps replaceable application'}
 Assert-TarsProtectedDirectory $parent
 return $journal
}
function Remove-TarsUpdateRecovery([string]$Directory){
 $task=Get-ScheduledTask -TaskName 'TarsAgentUpdateRecovery' -ErrorAction SilentlyContinue
 $guard=Join-Path $Directory 'windows-update-recovery.ps1'
 if($task){
  if(@($task.Actions).Count -ne 1 -or $task.Actions[0].Arguments -notlike ('*"'+$guard+'"*')){throw 'Recovery task belongs to another installation'}
 }
 # Keep protected recovery code and the lock inode stable. If unregistering fails,
 # a later trigger can still run and remove the now-idle recovery registration.
 $journal=Join-Path $Directory 'journal.json'
 if(Test-Path -LiteralPath $journal){Remove-Item -LiteralPath $journal -Force}
 if($task){Unregister-ScheduledTask -TaskName 'TarsAgentUpdateRecovery' -Confirm:$false}
}
function Sync-TarsRecoveryFiles([string[]]$Paths){
 foreach($path in $Paths){
  $entry=Get-Item -LiteralPath $path
  if($entry.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Recovery registration must not use reparse points'}
  $file=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Write,[IO.FileShare]::ReadWrite)
  try{$file.Flush($true)}finally{$file.Dispose()}
 }
}
function Sync-TarsRecoveryRegistry([string]$SubKey){
 if(-not ('TarsAgent.RecoveryRegistration' -as [type])){
  Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
namespace TarsAgent { public static class RecoveryRegistration {
 [DllImport("advapi32.dll")]
 public static extern int RegFlushKey(SafeRegistryHandle key);
}}
'@
 }
 # RegFlushKey requires KEY_QUERY_VALUE, not permission to modify this
 # SYSTEM-owned scheduler cache. Preserve its existing security descriptor.
 $cache=[Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($SubKey,$false)
 if(-not $cache){throw 'Cannot open recovery task registration cache'}
 try{if([TarsAgent.RecoveryRegistration]::RegFlushKey($cache.Handle) -ne 0){throw 'Cannot persist recovery task registration'}}finally{$cache.Dispose()}
}
function Sync-TarsRecoveryRegistration([string]$Directory){
 # Task Scheduler's successful registration does not make its registry cache
 # durable. A power cut can otherwise leave the task XML but no registered task.
 # Persist both the executable recovery files and the TaskCache before stopping
 # the working installation. No machine-wide service or task is reconfigured.
 Sync-TarsRecoveryFiles @((Join-Path $Directory 'windows-update-recovery.ps1'),(Join-Path $Directory 'windows-services.ps1'),(Join-Path $env:SystemRoot 'System32\Tasks\TarsAgentUpdateRecovery'))
 Sync-TarsRecoveryRegistry 'SOFTWARE\Microsoft\Windows NT\CurrentVersion\Schedule\TaskCache'
}
function Sync-TarsInstalledRegistration([string]$Installation){
 # Do not discard the transaction journal until the replacement's startup
 # registration is durable too, including SCM's separate SYSTEM hive.
 Sync-TarsRecoveryFiles @((Join-Path $env:SystemRoot 'System32\Tasks\TarsAgentWorkstation'),(Join-Path $Installation 'resources\tars-service\workstation-launch.vbs'),(Join-Path $Installation 'resources\tars-service\service-registration.json'))
 Sync-TarsRecoveryRegistry 'SOFTWARE\Microsoft\Windows NT\CurrentVersion\Schedule\TaskCache'
 Sync-TarsRecoveryRegistry 'SYSTEM\CurrentControlSet\Services'
}
function Initialize-TarsUpdateRecovery([string]$Installation,[string]$State,[string]$Owner,[string]$Transaction,[string]$IdentityHash,[ValidateSet('staging','prepared')][string]$Phase='prepared'){
 $directory=Join-Path (Split-Path -Parent $Installation) '.tars-agent-update-recovery'
 if(-not(Test-Path -LiteralPath $directory)){New-Item -ItemType Directory -Path $directory|Out-Null}
 Assert-TarsProtectedDirectory $directory
 $lock=[IO.File]::Open((Join-Path $directory 'update.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
 $journalWritten=$false
 try{
  if(Test-Path -LiteralPath (Join-Path $directory 'journal.json')){throw 'An interrupted update must recover before another update starts'}
  $guard=Join-Path $directory 'windows-update-recovery.ps1'
  $task=Get-ScheduledTask -TaskName 'TarsAgentUpdateRecovery' -ErrorAction SilentlyContinue
  if($task -and (@($task.Actions).Count -ne 1 -or $task.Actions[0].Arguments -notlike ('*"'+$guard+'"*'))){throw 'An existing update recovery task belongs to another installation'}
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'windows-update-recovery.ps1') -Destination $guard -Force
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'windows-services.ps1') -Destination (Join-Path $directory 'windows-services.ps1') -Force
  $journal=[ordered]@{schema=1;transaction=$Transaction;installation=$Installation;state=$State;owner=$Owner;identityHash=$IdentityHash;phase=$Phase}
  Write-TarsUpdateJournal $directory $journal;$journalWritten=$true
  $powershell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $arguments='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$guard+'" -RecoveryDirectory "'+$directory+'"'
  $action=New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $directory
  $triggers=@((New-ScheduledTaskTrigger -AtStartup),(New-ScheduledTaskTrigger -AtLogOn),(New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)))
  $principal=New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  $settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName 'TarsAgentUpdateRecovery' -Action $action -Trigger $triggers -Principal $principal -Settings $settings -Force|Out-Null
  Sync-TarsRecoveryRegistration $directory
  return @{directory=$directory;lock=$lock;journal=$journal}
 }catch{if($journalWritten){Remove-Item -LiteralPath (Join-Path $directory 'journal.json') -Force -ErrorAction SilentlyContinue};$lock.Dispose();throw}
}
function Stop-TarsRecoveryProcesses([string]$Installation){
 $launcher='"'+(Join-Path $Installation 'resources\tars-service\workstation-launch.vbs')+'"'
 $owned=@(Get-CimInstance Win32_Process|Where-Object {
  ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($Installation+'\',[StringComparison]::OrdinalIgnoreCase)) -or
  ($_.Name -eq 'wscript.exe' -and $_.CommandLine -and $_.CommandLine.Trim().EndsWith($launcher,[StringComparison]::OrdinalIgnoreCase))
 })
 foreach($process in $owned){
  $current=Get-CimInstance Win32_Process -Filter ('ProcessId='+$process.ProcessId)
  if(-not $current -or $current.CreationDate -ne $process.CreationDate -or $current.CommandLine -ne $process.CommandLine){continue}
  & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $process.ProcessId /T /F 2>$null|Out-Null
 }
}
if($FunctionsOnly){return}
$principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator rights required for update recovery'}
if(-not $RecoveryDirectory -or -not [IO.Path]::IsPathRooted($RecoveryDirectory)){throw 'Absolute recovery directory required'}
$directory=[IO.Path]::GetFullPath($RecoveryDirectory).TrimEnd('\')
if((Split-Path -Leaf $directory) -ne '.tars-agent-update-recovery'){throw 'Unexpected update recovery directory'}
Assert-TarsProtectedDirectory $directory
$lock=$null
$phase='acquire-lock'
try{
 try{$lock=[IO.File]::Open((Join-Path $directory 'update.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)}
 catch [IO.IOException]{return} # The updater is still active. Do not interfere with it.
 if(-not(Test-Path -LiteralPath (Join-Path $directory 'journal.json'))){Remove-TarsUpdateRecovery $directory;return}
 $phase='read-journal';$journal=Read-TarsUpdateJournal $directory
 $installation=$journal.installation;$state=$journal.state
 $identity=Join-Path $state 'access-token'
 if((Get-FileHash -LiteralPath $identity -Algorithm SHA256).Hash -ne $journal.identityHash){throw 'Recovery refused a different workstation identity'}
 $parent=Split-Path -Parent $installation
 $backup=Join-Path $parent ('.tars-previous-'+$journal.transaction)
 $incoming=Join-Path $parent ('.tars-update-'+$journal.transaction)
 if($journal.phase -eq 'staging'){
  # No live service has been touched. Discard the interrupted snapshot/extraction
  # under the same exclusive lock; do not restart the working workstation.
  Assert-TarsProtectedDirectory $installation
  if(Test-Path -LiteralPath $incoming){Assert-TarsProtectedDirectory $incoming;Remove-Item -LiteralPath $incoming -Recurse -Force}
  Remove-TarsUpdateRecovery $directory
  [pscustomobject]@{Recovered=$true;StagingDiscarded=$true;IdentityPreserved=$true}|ConvertTo-Json -Compress
  return
 }
 if($journal.phase -eq 'prepared' -and (Test-Path -LiteralPath $backup)){
  Assert-TarsProtectedDirectory $backup
  if(Test-Path -LiteralPath $installation){
   Assert-TarsProtectedDirectory $installation
   # Use the protected recovery copy even if the replacement itself is damaged.
   $phase='uninstall-partial';& (Join-Path $directory 'windows-services.ps1') -Action Uninstall -InstallDirectory $installation
   Stop-TarsRecoveryProcesses $installation
   Remove-Item -LiteralPath $installation -Recurse -Force
  }
  $phase='restore-backup';Move-Item -LiteralPath $backup -Destination $installation
 }
 Assert-TarsProtectedDirectory $installation
 $system=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value -eq 'S-1-5-18'
 # At boot there may be no interactive user. Register that user's logon task,
 # start the network service, and explicitly leave authenticated readiness pending.
 $phase='install-services';& (Join-Path $directory 'windows-services.ps1') -Action Install -InstallDirectory $installation -UserStateDirectory $state -InteractiveUser $journal.owner -DeferUserReadiness:$system
 Sync-TarsInstalledRegistration $installation
 if((Get-FileHash -LiteralPath $identity -Algorithm SHA256).Hash -ne $journal.identityHash){throw 'Recovered workstation identity changed'}
 $phase='cleanup';foreach($path in @($backup,$incoming)){if(Test-Path -LiteralPath $path){Assert-TarsProtectedDirectory $path;Remove-Item -LiteralPath $path -Recurse -Force}}
 Remove-TarsUpdateRecovery $directory
 [pscustomobject]@{Recovered=$true;KeptCommittedVersion=($journal.phase -eq 'committed');IdentityPreserved=$true;UserReadinessPending=$system}|ConvertTo-Json -Compress
}catch{
 $failure=$_
 # A boot task has no interactive console. Keep a bounded, protected diagnostic
 # without writing the journal, identity token or model configuration into it.
 try{
  $message=($failure|Out-String)
  $record=@{phase=$phase;utc=[DateTime]::UtcNow.ToString('o');error=$message.Substring(0,[Math]::Min(8192,$message.Length))}|ConvertTo-Json -Compress
  [IO.File]::WriteAllText((Join-Path $directory 'last-recovery-error.json'),$record)
 }catch{}
 throw $failure
}finally{if($lock){$lock.Dispose()}}
