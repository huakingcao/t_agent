[CmdletBinding()]
param(
 [Parameter(Mandatory=$true)][string]$InstallDirectory,
 [Parameter(Mandatory=$true)][string]$Archive,
 [Parameter(Mandatory=$true)][string]$SignedManifest,
 [Parameter(Mandatory=$true)][string]$UserStateDirectory,
 [Parameter(Mandatory=$true)][ValidatePattern('^S-1-5-(\d+-)*\d+$')][string]$OwnerSid,
 [Parameter(Mandatory=$true)][ValidatePattern('^TarsAgentUpdate-[a-f0-9]{24}$')][string]$TaskName,
 [switch]$Run
)
$ErrorActionPreference='Stop'
$principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator authorization required'}
$installation=[IO.Path]::GetFullPath($InstallDirectory).TrimEnd('\')
$programFiles=[Environment]::GetFolderPath('ProgramFiles')
if([IO.Path]::GetDirectoryName($installation) -ne $programFiles -or [IO.Path]::GetFileName($installation).StartsWith('.')){throw 'Protected product installation required'}
foreach($value in @($InstallDirectory,$Archive,$SignedManifest,$UserStateDirectory)){
 if($value.Length -gt 2048 -or $value -notmatch '^[a-zA-Z]:\\' -or $value -match '[\x00-\x1f"]' -or $value.Substring(2).Contains(':') -or @($value.Split('\')|Where-Object {$_ -in @('.','..')}).Count){throw 'Bounded local paths without traversal required'}
}
$Archive=[IO.Path]::GetFullPath($Archive)
$SignedManifest=[IO.Path]::GetFullPath($SignedManifest)
$UserStateDirectory=[IO.Path]::GetFullPath($UserStateDirectory)
if($OwnerSid -eq 'S-1-5-18'){throw 'Interactive desktop owner required'}
$owner=([Security.Principal.SecurityIdentifier]$OwnerSid).Translate([Security.Principal.NTAccount]).Value
$registrationPath=Join-Path $installation 'resources\tars-service\service-registration.json'
$writeRights=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
function Assert-ProtectedDirectory([string]$Directory){
 $item=Get-Item -LiteralPath $Directory
 if(-not $item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Protected ordinary directory required'}
 foreach($rule in (Get-Acl -LiteralPath $Directory).GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
  if($rule.AccessControlType -eq 'Allow' -and ($rule.FileSystemRights -band $writeRights) -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544','S-1-3-0','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')){throw 'Update directory permits unprivileged modification'}
 }
}
Assert-ProtectedDirectory $programFiles
Assert-ProtectedDirectory $installation
$helperDirectory=Join-Path $installation 'resources\tars-install'
Assert-ProtectedDirectory (Join-Path $installation 'resources')
Assert-ProtectedDirectory $helperDirectory
if([IO.Path]::GetFullPath($PSCommandPath) -ne (Join-Path $helperDirectory 'windows-update-handoff.ps1') -or (Get-Item -LiteralPath $PSCommandPath).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Handoff must run from its protected installed script'}
$registration=Get-Content -LiteralPath $registrationPath -Raw|ConvertFrom-Json
if($registration.schema -ne 1 -or $registration.platform -ne 'win32' -or $registration.owner -ne $OwnerSid -or $registration.workstationState -ne $UserStateDirectory){throw 'Installed service owner or state differs'}
$productState=Join-Path $env:ProgramData 'TarsAgent'
Assert-ProtectedDirectory $productState
$receipts=Join-Path $productState 'UpdateHandoffs'
if(-not(Test-Path -LiteralPath $receipts)){[IO.Directory]::CreateDirectory($receipts)|Out-Null}
if((Get-Item -LiteralPath $receipts).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Update receipt directory must not be redirected'}
& (Join-Path $env:SystemRoot 'System32\icacls.exe') $receipts '/inheritance:r' '/grant:r' '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX'|Out-Null
if($LASTEXITCODE -ne 0){throw 'Cannot protect update receipts'}
Assert-ProtectedDirectory $receipts
$receipt=Join-Path $receipts ($TaskName+'.json')
function Write-Receipt([string]$Phase,[string]$Message=''){
 $temporary=$receipt+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
 $bytes=(New-Object Text.UTF8Encoding($false)).GetBytes((@{schema=1;task=$TaskName;phase=$Phase;message=$Message.Substring(0,[Math]::Min(512,$Message.Length))}|ConvertTo-Json -Compress))
 $file=$null
 try{
  $file=[IO.File]::Open($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $file.Write($bytes,0,$bytes.Length);$file.Flush($true);$file.Dispose();$file=$null
  if(Test-Path -LiteralPath $receipt){[IO.File]::Replace($temporary,$receipt,[System.Management.Automation.Language.NullString]::Value)}else{[IO.File]::Move($temporary,$receipt)}
 }finally{if($file){$file.Dispose()};if(Test-Path -LiteralPath $temporary){Remove-Item -LiteralPath $temporary -Force}}
}
$powershell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if(-not $Run){
 if(Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue){throw 'Update handoff already exists'}
 function Quote([string]$Value){return "'"+$Value.Replace("'","''")+"'"}
 $command='$ErrorActionPreference=''Stop''; & '+(Quote $PSCommandPath)+' -Run -InstallDirectory '+(Quote $installation)+' -Archive '+(Quote $Archive)+' -SignedManifest '+(Quote $SignedManifest)+' -UserStateDirectory '+(Quote $UserStateDirectory)+' -OwnerSid '+(Quote $OwnerSid)+' -TaskName '+(Quote $TaskName)+' *> '+(Quote (Join-Path $receipts ($TaskName+'.log')))
 $encoded=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
 $action=New-ScheduledTaskAction -Execute $powershell -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand '+$encoded)
 $identity=New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
 $trigger=New-ScheduledTaskTrigger -AtStartup
 $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 Register-ScheduledTask -TaskName $TaskName -Action $action -Principal $identity -Settings $settings -Trigger $trigger|Out-Null
 try{Write-Receipt 'queued';Start-ScheduledTask -TaskName $TaskName}catch{Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false;throw}
 @{scheduled=$true;task=$TaskName}|ConvertTo-Json -Compress
 return
}
if([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne 'S-1-5-18'){throw 'Update runner must be the registered system task'}
if(Test-Path -LiteralPath $receipt){
 $previous=Get-Content -LiteralPath $receipt -Raw|ConvertFrom-Json
 if($previous.schema -ne 1 -or $previous.task -ne $TaskName){throw 'System handoff receipt identity differs'}
 if($previous.phase -in @('completed','failed')){Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue;return}
}
$resumeTask=$TaskName+'-Resume'
try{
 Write-Receipt 'installing'
 & (Join-Path $installation 'resources\tars-install\windows-update.ps1') -InstallDirectory $installation -Archive $Archive -SignedManifest $SignedManifest -UserStateDirectory $UserStateDirectory -InteractiveUser $owner
 Write-Receipt 'completed'
 $resumeAction=New-ScheduledTaskAction -Execute (Join-Path $installation 'tars-agent-desktop.exe') -Argument '--architecture-prototype'
 $resumeIdentity=New-ScheduledTaskPrincipal -UserId $OwnerSid -LogonType Interactive -RunLevel Limited
 $resumeSettings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 Register-ScheduledTask -TaskName $resumeTask -Action $resumeAction -Principal $resumeIdentity -Settings $resumeSettings|Out-Null
 Start-ScheduledTask -TaskName $resumeTask
 Start-Sleep -Seconds 5
}catch{Write-Receipt 'failed' $_.Exception.Message;throw}
finally{
 Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
 Unregister-ScheduledTask -TaskName $resumeTask -Confirm:$false -ErrorAction SilentlyContinue
}
