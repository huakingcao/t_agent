param(
 [Parameter(Mandatory=$true)][ValidateSet('Install','Uninstall','Restart')][string]$Action,
 [Parameter(Mandatory=$true)][string]$InstallDirectory,
 [string]$UserStateDirectory,
 [string]$InteractiveUser,
 [switch]$DeferUserReadiness
)
$ErrorActionPreference='Stop'
$principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator rights required for the product network service'}
if($DeferUserReadiness -and [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne 'S-1-5-18'){throw 'Deferred readiness is reserved for the SYSTEM boot recovery task'}
$installation=[IO.Path]::GetFullPath($InstallDirectory)
if(-not [IO.Path]::IsPathRooted($InstallDirectory) -or $installation -match '[\r\n"]'){throw 'Invalid installation directory'}
$programFiles=[IO.Path]::GetFullPath([Environment]::GetFolderPath('ProgramFiles')).TrimEnd('\')+'\'
if(-not $installation.StartsWith($programFiles,[StringComparison]::OrdinalIgnoreCase)){throw 'System service installation must be inside protected Program Files'}
$acl=Get-Acl $installation
$writeRights=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
 $sid=$rule.IdentityReference.Value
 if($rule.AccessControlType -eq 'Allow' -and ($rule.FileSystemRights -band $writeRights) -and $sid -notin @('S-1-5-18','S-1-5-32-544','S-1-3-0','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')){throw 'Installation directory permits unprivileged modification'}
}
$runtime=Join-Path $installation 'resources/tars-runtime'
$network=Join-Path $runtime 'network/tars-agent-network.exe'
$electron=Join-Path $installation 'tars-agent-desktop.exe'
$entry=Join-Path $installation 'resources/tars-service/desktop-service.mjs'
$taskName='TarsAgentWorkstation'
$desktopTaskName='TarsAgentDesktop'
$powerServiceName='TarsAgentPower'
$powerBinary=Join-Path $installation 'resources/tars-service/tars-power-control.exe'
$gatewayServiceName='TarsAgentDesktopGateway'
$captureServiceName='TarsAgentCapture'
$gatewayBinary=Join-Path $installation 'resources/tars-service/tars-system-desktop.exe'
$captureBinary=Join-Path $runtime 'capture/winvnc.exe'
$systemState=Join-Path $env:ProgramData 'TarsAgent/desktop'
function Set-HkAagentSecureAttention([switch]$Restore){
 # Windows allows software Ctrl+Alt+Delete only through its service SAS policy.
 # Preserve the previous value and restore it only if it still equals ours.
 $policy='HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
 $file=Join-Path $systemState 'secure-attention-policy.json'
 $current=(Get-ItemProperty $policy -Name SoftwareSASGeneration -ErrorAction SilentlyContinue).SoftwareSASGeneration
 if($Restore){
  if(-not(Test-Path -LiteralPath $file)){return}
  $record=Get-Content -LiteralPath $file -Raw|ConvertFrom-Json
  if($record.schema -ne 1 -or $record.applied -notin @(1,3) -or $record.original -notin @($null,0,2)){throw 'Invalid secure attention restoration record'}
  if($current -ne $record.applied){return}
  if($null -eq $record.original){Remove-ItemProperty $policy -Name SoftwareSASGeneration}
  else{Set-ItemProperty $policy -Name SoftwareSASGeneration -Value ([int]$record.original) -Type DWord}
  Remove-Item -LiteralPath $file;return
 }
 if($null -ne $current -and $current -notin @(0,1,2,3)){throw 'Unsupported Windows secure attention policy'}
 if($current -in @(1,3)){return}
 if(Test-Path -LiteralPath $file){throw 'Previous secure attention policy restoration is pending'}
 $applied=if($current -eq 2){3}else{1}
 $record=@{schema=1;original=$current;applied=$applied}|ConvertTo-Json -Compress
 $handle=[IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$bytes=[Text.Encoding]::UTF8.GetBytes($record);$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
 New-ItemProperty $policy -Name SoftwareSASGeneration -Value $applied -PropertyType DWord -Force|Out-Null
}
$powerService=Get-CimInstance Win32_Service -Filter "Name='$powerServiceName'"
$gatewayService=Get-CimInstance Win32_Service -Filter "Name='$gatewayServiceName'"
$captureService=Get-CimInstance Win32_Service -Filter "Name='$captureServiceName'"
foreach($pair in @(@($gatewayService,$gatewayBinary),@($captureService,$captureBinary),@($powerService,$powerBinary))){
 if($pair[0] -and $pair[0].PathName -ne ('"'+$pair[1]+'"') -and $pair[0].PathName -ne ('"'+$pair[1]+'" -service')){throw 'Existing system desktop service belongs to a different installation'}
}

$serviceName='TarsAgentNetwork'
$registration=Join-Path $installation 'resources/tars-service/service-registration.json'
function Checked([string]$program,[string[]]$arguments){
 # GUI-subsystem executables do not reliably update LASTEXITCODE through '&'.
 # Wait explicitly, including when Electron is used as the bundled Node runtime.
 $info=New-Object Diagnostics.ProcessStartInfo
 $info.FileName=$program;$info.UseShellExecute=$false;$info.CreateNoWindow=$true
 $info.Arguments=($arguments|ForEach-Object {'"'+(($_ -replace '(\\*)"','$1$1\"') -replace '(\\+)$','$1$1')+'"'}) -join ' '
 $child=[Diagnostics.Process]::Start($info)
 try{
  if(-not $child.WaitForExit(90000)){try{$child.Kill()}catch{};throw 'Product installation command timed out'}
  if($child.ExitCode -ne 0){throw "$program failed ($($child.ExitCode))"}
 }finally{$child.Dispose()}
}
# An existing product name must belong to this exact protected installation.
$service=Get-CimInstance Win32_Service -Filter "Name='$serviceName'"
if($service){
 $expected='"'+$network+'"'
 if($service.PathName -ne $network -and $service.PathName -ne $expected){throw 'Existing service belongs to a different installation; refusing to modify it'}
}
$task=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if($task -and @($task.Actions|Where-Object {$_.Execute -ne 'wscript.exe' -or $_.Arguments -ne ('"'+(Join-Path $installation 'resources/tars-service/workstation-launch.vbs')+'"')}).Count){throw 'Existing scheduled task belongs to a different installation'}
$desktopTask=Get-ScheduledTask -TaskName $desktopTaskName -ErrorAction SilentlyContinue
if($desktopTask -and @($desktopTask.Actions|Where-Object {$_.Execute -ne $electron -or $_.Arguments}).Count){throw 'Existing desktop startup task belongs to a different installation'}
function StopWorkstationTask {
 # Task Scheduler may stop its script without reaping Electron grandchildren.
 # Capture the exact protected launcher's process tree before stopping the task.
 $launcherPath=Join-Path $installation 'resources/tars-service/workstation-launch.vbs'
 $launcherPattern='^"?(?:[^"\r\n]*\\)?wscript\.exe"?\s+"'+[regex]::Escape($launcherPath.Replace('/','\'))+'"\s*$'
 $entryPattern='^"'+[regex]::Escape($electron.Replace('/','\'))+'"\s+"'+[regex]::Escape($entry.Replace('/','\'))+'"\s+workstation\s+"'+[regex]::Escape($runtime.Replace('/','\'))+'"\s+'
 $owned=@(Get-CimInstance Win32_Process | Where-Object {
  $_.CommandLine -and (($_.Name -eq 'wscript.exe' -and $_.CommandLine.Replace('/','\') -match $launcherPattern) -or
   ($_.Name -eq 'tars-agent-desktop.exe' -and $_.CommandLine.Replace('/','\') -match $entryPattern))
 })
 foreach($process in $owned){
  $current=Get-CimInstance Win32_Process -Filter ("ProcessId="+$process.ProcessId)
  if(-not $current -or $current.CreationDate -ne $process.CreationDate -or $current.CommandLine -ne $process.CommandLine){continue}
  # Killing the wrapper tree also closes only this service's adapter/capture children.
  $info=New-Object Diagnostics.ProcessStartInfo
  $info.FileName=Join-Path $env:SystemRoot 'System32/taskkill.exe'
  $info.Arguments='/PID '+$process.ProcessId+' /T /F';$info.UseShellExecute=$false;$info.CreateNoWindow=$true
  $info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
  $killer=[Diagnostics.Process]::Start($info)
  $outputRead=$killer.StandardOutput.ReadToEndAsync();$errorRead=$killer.StandardError.ReadToEndAsync()
  try{if(-not $killer.WaitForExit(15000)){try{$killer.Kill()}catch{};throw 'Workstation process tree did not stop'}}finally{$killer.Dispose()}
 }
 if($task){Stop-ScheduledTask $taskName}
 $deadline=(Get-Date).AddSeconds(10)
 do{
  $remaining=@(Get-CimInstance Win32_Process | Where-Object {$_.Name -eq 'tars-agent-desktop.exe' -and $_.CommandLine -and $_.CommandLine.Replace('/','\') -match $entryPattern})
  if($remaining.Count -eq 0){return}
  Start-Sleep -Milliseconds 100
 }while((Get-Date) -lt $deadline)
 throw 'Previous workstation service is still running'
}
if($Action -eq 'Restart'){
 if($powerService){Restart-Service $powerServiceName}
 if($gatewayService){Restart-Service $gatewayServiceName}
 if($captureService){Restart-Service $captureServiceName}
 if(-not $service){throw 'Product network service is not installed'}
 Restart-Service $serviceName
 if($task){StopWorkstationTask;Start-ScheduledTask $taskName};return
}
if($Action -eq 'Uninstall'){
 Set-HkAagentSecureAttention -Restore
 foreach($name in @($powerServiceName,$gatewayServiceName,$captureServiceName)){if(Get-Service $name -ErrorAction SilentlyContinue){Stop-Service $name -Force;Checked 'sc.exe' @('delete',$name)}}
 if($desktopTask){Unregister-ScheduledTask $desktopTaskName -Confirm:$false}
 StopWorkstationTask
 if($task){Unregister-ScheduledTask $taskName -Confirm:$false}
 if($service){Checked $network @('uninstall-system-daemon')}
 if(Test-Path $registration){Remove-Item -LiteralPath $registration}
 . (Join-Path $PSScriptRoot 'windows-update-recovery.ps1') -FunctionsOnly
 Sync-TarsRecoveryRegistry 'SOFTWARE\Microsoft\Windows NT\CurrentVersion\Schedule\TaskCache'
 Sync-TarsRecoveryRegistry 'SYSTEM\CurrentControlSet\Services'
 # Preserve pairing, receipts, model credentials and Codex history. Never remove shared Wintun.
 return
}
if(-not $InteractiveUser -or -not [IO.Path]::IsPathRooted($UserStateDirectory) -or $UserStateDirectory -match '[\r\n"]'){throw 'Interactive owner and absolute user state path required'}
$owner=New-Object Security.Principal.NTAccount($InteractiveUser)
$ownerSid=$owner.Translate([Security.Principal.SecurityIdentifier]).Value
foreach($ownedTask in @($task,$desktopTask)){
 if($ownedTask){
  $existingUser=$ownedTask.Principal.UserId
  if($existingUser -ne $ownerSid){
   # Task Scheduler may retain a short account name while the installer resolves
   # DOMAIN\user. Compare the actual SID, never rename/recreate another owner.
   try{
    $existingAccount=New-Object Security.Principal.NTAccount($existingUser)
    $existingSid=$existingAccount.Translate([Security.Principal.SecurityIdentifier]).Value
   }catch{throw 'Existing product task owner cannot be resolved'}
   if($existingSid -ne $ownerSid){throw 'Existing product task belongs to a different interactive owner'}
  }
 }
}
$manifest=Get-Content (Join-Path $runtime 'manifest.json') -Raw|ConvertFrom-Json
if($manifest.platform -ne 'win32' -or $manifest.stage -ne 'acceptance-pending'){throw 'Installed runtime identity mismatch'}
foreach($name in @('network','networkBridge','networkDriver','server','python','windowsCapture','windowsCapturePassword')){
 $component=$manifest.components.$name
 if(-not $component -or $component.path -match '(^/|\\|:|(^|/)\.\.(/|$))'){throw 'Invalid installed component path'}
 $file=Join-Path $runtime $component.path
 if((Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant() -ne $component.sha256){throw "Installed component checksum mismatch: $name"}
}
foreach($file in @($electron,$entry)){if(-not(Test-Path $file -PathType Leaf)){throw 'Incomplete desktop installation'}}
StopWorkstationTask
# Launch file lives under the admin-protected installation; its contents never contain keys.
$launcher=Join-Path $installation 'resources/tars-service/workstation-launch.vbs'
$vbs=@'
Set shell = CreateObject("WScript.Shell")
shell.Environment("Process")("ELECTRON_RUN_AS_NODE") = "1"
' Own child crash recovery: Task Scheduler can classify a completed script action
' as successful even when its child was killed. Bound recovery to three retries
' within an hour, and never restart a child that exited normally.
windowStarted = Now
restarts = 0
Do
 On Error Resume Next
 result = shell.Run("COMMAND", 0, True)
 launchError = Err.Number
 Err.Clear
 On Error GoTo 0
 If launchError = 0 And result = 0 Then WScript.Quit 0
 If DateDiff("s", windowStarted, Now) >= 3600 Then
  windowStarted = Now
  restarts = 0
 End If
 If restarts >= 3 Then WScript.Quit 1
 restarts = restarts + 1
 WScript.Sleep 5000 * restarts
Loop
'@
$command='"'+$electron+'" "'+$entry+'" workstation "'+$runtime+'" "'+$UserStateDirectory+'"'
[IO.File]::WriteAllText($launcher,$vbs.Replace('COMMAND',$command.Replace('"','""')))
$powerCreated=$false;$networkCreated=$false;$taskCreated=$false;$desktopCreated=$false;$gatewayCreated=$false;$captureCreated=$false
try{
 if(-not $service){Checked $network @('install-system-daemon');$networkCreated=$true}
 $actionObject=New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"'+$launcher+'"') -WorkingDirectory $installation
 $trigger=New-ScheduledTaskTrigger -AtLogOn -User $InteractiveUser
 $identity=New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 # A power cut during an older uninstall can preserve TaskCache while losing
 # the task XML. Replacing that orphaned definition may keep the missing file;
 # remove only the already ownership-checked registration before recreating it.
 $taskFile=Join-Path $env:SystemRoot 'System32\Tasks\TarsAgentWorkstation'
 if($task -and -not [IO.File]::Exists($taskFile)){
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  $task=$null
 }
 Register-ScheduledTask -TaskName $taskName -Action $actionObject -Trigger $trigger -Principal $identity -Settings $settings -Force|Out-Null
 $desktopAction=New-ScheduledTaskAction -Execute $electron -WorkingDirectory $installation
 Register-ScheduledTask -TaskName $desktopTaskName -Action $desktopAction -Trigger $trigger -Principal $identity -Settings $settings -Force|Out-Null
 $desktopCreated=$true
 $taskCreated=$true;Start-Service $serviceName
 try{Start-ScheduledTask $taskName}catch{
  # SCHED_E_USER_NOT_LOGGED_ON is expected before the owner's next logon.
  if(-not $DeferUserReadiness -or ($_.Exception.HResult -band 0xffffffffL) -ne 0x80041320L){throw}
 }
 $previousRunAsNode=$env:ELECTRON_RUN_AS_NODE
 try{
  $env:ELECTRON_RUN_AS_NODE='1'
  if(-not $DeferUserReadiness){Checked $electron @((Join-Path $installation 'resources/tars-service/installation-health.mjs'),$runtime,$UserStateDirectory)}
 }finally{$env:ELECTRON_RUN_AS_NODE=$previousRunAsNode}
 if(-not(Test-Path $powerBinary -PathType Leaf)){throw 'Independent power service wrapper missing'}
 if(-not(Test-Path $gatewayBinary -PathType Leaf)){throw 'System desktop service wrapper missing'}
 New-Item -ItemType Directory -Force $systemState | Out-Null
 Checked 'icacls.exe' @($systemState,'/inheritance:r','/grant:r','*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F')
 Set-HkAagentSecureAttention
 $previousRunAsNode=$env:ELECTRON_RUN_AS_NODE
 try{
  $env:ELECTRON_RUN_AS_NODE='1'
  Checked $electron @((Join-Path $installation 'resources/tars-service/system-desktop.mjs'),'provision',$runtime,$systemState,$UserStateDirectory)
 }finally{$env:ELECTRON_RUN_AS_NODE=$previousRunAsNode}
 if(-not $captureService){New-Service -Name $captureServiceName -BinaryPathName ('"'+$captureBinary+'" -service') -StartupType Automatic | Out-Null;$captureCreated=$true}
 if(-not $gatewayService){New-Service -Name $gatewayServiceName -BinaryPathName ('"'+$gatewayBinary+'"') -StartupType Automatic -DependsOn $serviceName | Out-Null;$gatewayCreated=$true}
 if(-not $powerService){New-Service -Name $powerServiceName -BinaryPathName ('"'+$powerBinary+'"') -StartupType Automatic | Out-Null;$powerCreated=$true}
 # Recovery must restart capture without stopping its own authenticated gateway.
 Checked 'sc.exe' @('config',$gatewayServiceName,'depend=',$serviceName)
 foreach($name in @($powerServiceName,$gatewayServiceName,$captureServiceName)){
  Checked 'sc.exe' @('failure',$name,'reset=','3600','actions=','restart/5000/restart/15000/restart/30000')
  Start-Service $name
 }
 $metadata=@{schema=1;platform='win32';systemDesktop=$true;owner=$ownerSid;workstationState=[IO.Path]::GetFullPath($UserStateDirectory)}|ConvertTo-Json -Compress
 [IO.File]::WriteAllText($registration,$metadata,(New-Object Text.UTF8Encoding($false)))
 . (Join-Path $PSScriptRoot 'windows-update-recovery.ps1') -FunctionsOnly
 Sync-TarsInstalledRegistration $installation
}catch{
 foreach($pair in @(@($powerCreated,$powerServiceName),@($gatewayCreated,$gatewayServiceName),@($captureCreated,$captureServiceName))){if($pair[0]){Stop-Service $pair[1] -Force -ErrorAction SilentlyContinue;& sc.exe delete $pair[1] | Out-Null}}
 if($desktopCreated -and -not $desktopTask){Unregister-ScheduledTask $desktopTaskName -Confirm:$false -ErrorAction SilentlyContinue}
 if($taskCreated -and -not $task){
  StopWorkstationTask
  Unregister-ScheduledTask $taskName -Confirm:$false -ErrorAction SilentlyContinue
 }
 if($networkCreated){& $network uninstall-system-daemon|Out-Null}
 throw
}
if($DeferUserReadiness){Write-Output 'Recovered network and registered workstation logon task; authenticated user readiness pending.';return}
Write-Output 'Installed product network service and limited interactive workstation task; user history and identity preserved.'
