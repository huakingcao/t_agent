param(
 [Parameter(Mandatory=$true)][ValidateSet('Install','Uninstall','Restart')][string]$Action,
 [Parameter(Mandatory=$true)][string]$InstallDirectory,
 [string]$UserStateDirectory,
 [string]$InteractiveUser
)
$ErrorActionPreference='Stop'
$principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator rights required for the product network service'}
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
 if(-not $service){throw 'Product network service is not installed'}
 Restart-Service $serviceName
 if($task){StopWorkstationTask;Start-ScheduledTask $taskName};return
}
if($Action -eq 'Uninstall'){
 StopWorkstationTask
 if($task){Unregister-ScheduledTask $taskName -Confirm:$false}
 if($service){Checked $network @('uninstall-system-daemon')}
 if(Test-Path $registration){Remove-Item -LiteralPath $registration}
 # Preserve pairing, receipts, model credentials and Codex history. Never remove shared Wintun.
 return
}
if(-not $InteractiveUser -or -not [IO.Path]::IsPathRooted($UserStateDirectory) -or $UserStateDirectory -match '[\r\n"]'){throw 'Interactive owner and absolute user state path required'}
$owner=New-Object Security.Principal.NTAccount($InteractiveUser)
$ownerSid=$owner.Translate([Security.Principal.SecurityIdentifier]).Value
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
$networkCreated=$false;$taskCreated=$false
try{
 if(-not $service){Checked $network @('install-system-daemon');$networkCreated=$true}
 $actionObject=New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"'+$launcher+'"') -WorkingDirectory $installation
 $trigger=New-ScheduledTaskTrigger -AtLogOn -User $InteractiveUser
 $identity=New-ScheduledTaskPrincipal -UserId $ownerSid -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 Register-ScheduledTask -TaskName $taskName -Action $actionObject -Trigger $trigger -Principal $identity -Settings $settings -Force|Out-Null
 $taskCreated=$true;Start-Service $serviceName;Start-ScheduledTask $taskName
 $previousRunAsNode=$env:ELECTRON_RUN_AS_NODE
 try{
  $env:ELECTRON_RUN_AS_NODE='1'
  Checked $electron @((Join-Path $installation 'resources/tars-service/installation-health.mjs'),$runtime,$UserStateDirectory)
 }finally{$env:ELECTRON_RUN_AS_NODE=$previousRunAsNode}
 $metadata=@{schema=1;platform='win32';owner=$ownerSid;workstationState=[IO.Path]::GetFullPath($UserStateDirectory)}|ConvertTo-Json -Compress
 [IO.File]::WriteAllText($registration,$metadata,(New-Object Text.UTF8Encoding($false)))
}catch{
 if($taskCreated -and -not $task){
  StopWorkstationTask
  Unregister-ScheduledTask $taskName -Confirm:$false -ErrorAction SilentlyContinue
 }
 if($networkCreated){& $network uninstall-system-daemon|Out-Null}
 throw
}
Write-Output 'Installed product network service and limited interactive workstation task; user history and identity preserved.'
