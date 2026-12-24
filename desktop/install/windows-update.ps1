[CmdletBinding(DefaultParameterSetName='Manual')]
param(
 [Parameter(Mandatory=$true)][string]$InstallDirectory,
 [Parameter(Mandatory=$true)][string]$Archive,
 [Parameter(Mandatory=$true,ParameterSetName='Manual')][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ArchiveSha256,
 [Parameter(Mandatory=$true,ParameterSetName='Signed')][string]$SignedManifest,
 [Parameter(Mandatory=$true)][string]$UserStateDirectory,
 [Parameter(Mandatory=$true)][string]$InteractiveUser
)
$ErrorActionPreference='Stop'
$principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if(-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator rights required for a managed desktop update'}
$installation=[IO.Path]::GetFullPath($InstallDirectory).TrimEnd('\')
$programFiles=[IO.Path]::GetFullPath([Environment]::GetFolderPath('ProgramFiles')).TrimEnd('\')+'\'
if(-not [IO.Path]::IsPathRooted($InstallDirectory) -or -not $installation.StartsWith($programFiles,[StringComparison]::OrdinalIgnoreCase) -or $installation -match '[\r\n"]'){
 throw 'Update target must be an existing protected Program Files installation'
}
$state=[IO.Path]::GetFullPath($UserStateDirectory)
if(-not [IO.Path]::IsPathRooted($UserStateDirectory) -or $state.Equals($installation,[StringComparison]::OrdinalIgnoreCase) -or $state.StartsWith($installation+'\',[StringComparison]::OrdinalIgnoreCase)){
 throw 'Persistent workstation state must be outside the replaceable installation'
}
$oldInstaller=Join-Path $installation 'resources\tars-install\windows-services.ps1'
if(-not(Test-Path -LiteralPath $oldInstaller -PathType Leaf)){throw 'Existing managed installation is missing its service installer'}
$parent=Split-Path -Parent $installation
# Validate the parent too: staging/rollback paths must never be writable by ordinary users.
$writeRights=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
foreach($directory in @($parent,$installation)){
 $item=Get-Item -LiteralPath $directory
 if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Update installation must not be a reparse point'}
 foreach($rule in (Get-Acl -LiteralPath $directory).GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
  if($rule.AccessControlType -eq 'Allow' -and ($rule.FileSystemRights -band $writeRights) -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544','S-1-3-0','S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')){throw 'Update location permits unprivileged modification'}
 }
}
$identity=Join-Path $state 'access-token'
if(-not(Test-Path -LiteralPath $identity -PathType Leaf)){throw 'Existing workstation identity is required before updating'}
$identityHash=(Get-FileHash -LiteralPath $identity -Algorithm SHA256).Hash
$suffix=[Guid]::NewGuid().ToString('N')
$incoming=Join-Path $parent ('.tars-update-'+$suffix)
$backup=Join-Path $parent ('.tars-previous-'+$suffix)
$policyLock=$null;$signedRelease=$null
$servicesTouched=$false;$oldMoved=$false;$newMoved=$false;$keepRecovery=$false;$recovery=$null
. (Join-Path $PSScriptRoot 'windows-update-recovery.ps1') -FunctionsOnly
function Test-TarsUpdateCheckpoint([string]$Name){
 if(-not $env:TARS_TEST_UPDATE_CHECKPOINT){return}
 if($env:TARS_TEST_OWNED_WINDOWS_VM -ne 'true' -or $env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){throw 'Update fault injection requires an explicitly owned acceptance VM'}
 if($env:TARS_TEST_UPDATE_CHECKPOINT -eq $Name){
  $path=Join-Path $PSScriptRoot 'tars-update-checkpoint.json'
  $temporary=$path+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
  $checkpointFile=$null
  try{
   $bytes=(New-Object Text.UTF8Encoding($false)).GetBytes((@{phase=$Name;process=$PID;transaction=$suffix}|ConvertTo-Json -Compress))
   $checkpointFile=[IO.File]::Open($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
   $checkpointFile.Write($bytes,0,$bytes.Length);$checkpointFile.Flush($true);$checkpointFile.Dispose();$checkpointFile=$null
   if(-not [TarsAgent.UpdateJournal]::MoveFileEx($temporary,$path,9)){throw 'Cannot publish owned interruption checkpoint'}
  }finally{if($checkpointFile){$checkpointFile.Dispose()};if(Test-Path -LiteralPath $temporary){Remove-Item -LiteralPath $temporary -Force}}
  # The external acceptance controller cuts guest power after observing this.
  Start-Sleep -Seconds 120
  throw 'Acceptance checkpoint was not interrupted by the external controller'
 }
}
function StopInstalledProcesses {
 # Older installers could unregister a failed task while leaving its wrapper alive.
 # Reap only executables inside this exact installation and its exact VBS launcher.
 $launcher='"'+(Join-Path $installation 'resources\tars-service\workstation-launch.vbs')+'"'
 $owned=@(Get-CimInstance Win32_Process|Where-Object {
  ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($installation+'\',[StringComparison]::OrdinalIgnoreCase)) -or
  ($_.Name -eq 'wscript.exe' -and $_.CommandLine -and $_.CommandLine.Trim().EndsWith($launcher,[StringComparison]::OrdinalIgnoreCase))
 })
 foreach($process in $owned){
  $current=Get-CimInstance Win32_Process -Filter ('ProcessId='+$process.ProcessId)
  if(-not $current -or $current.CreationDate -ne $process.CreationDate -or $current.CommandLine -ne $process.CommandLine){continue}
  $info=New-Object Diagnostics.ProcessStartInfo
  $info.FileName=Join-Path $env:SystemRoot 'System32\taskkill.exe';$info.Arguments='/PID '+$process.ProcessId+' /T /F'
  $info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
  $killer=[Diagnostics.Process]::Start($info);$output=$killer.StandardOutput.ReadToEndAsync();$errors=$killer.StandardError.ReadToEndAsync()
  try{if(-not $killer.WaitForExit(15000)){try{$killer.Kill()}catch{};throw 'Installed process tree did not terminate'}}finally{$killer.Dispose()}
 }
 $deadline=(Get-Date).AddSeconds(15)
 do{
  $remaining=@(Get-CimInstance Win32_Process|Where-Object {$_.ExecutablePath -and $_.ExecutablePath.StartsWith($installation+'\',[StringComparison]::OrdinalIgnoreCase)})
  if($remaining.Count -eq 0){return}
  Start-Sleep -Milliseconds 100
 }while((Get-Date) -lt $deadline)
 throw 'Installed application processes did not stop before replacing files'
}
function RemoveStoppedInstallation {
 $deadline=(Get-Date).AddSeconds(15)
 do{
  try{Remove-Item -LiteralPath $installation -Recurse -Force;return}catch{
   if((Get-Date) -ge $deadline){throw};Start-Sleep -Milliseconds 250
  }
 }while($true)
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
try{
 if($PSCmdlet.ParameterSetName -eq 'Signed'){
  $policyRoot=Join-Path $parent '.tars-agent-update-policy'
  New-Item -ItemType Directory -Path $policyRoot -Force|Out-Null
  $hasher=[Security.Cryptography.SHA256]::Create()
  try{$policyId=([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($installation.ToLowerInvariant())))).Replace('-','').ToLowerInvariant()}finally{$hasher.Dispose()}
  $policyDirectory=Join-Path $policyRoot $policyId
  New-Item -ItemType Directory -Path $policyDirectory -Force|Out-Null
  foreach($protected in @($policyRoot,$policyDirectory,(Join-Path $installation 'resources\tars-service'))){Assert-TarsProtectedDirectory $protected}
  $policyLock=[IO.File]::Open((Join-Path $policyDirectory 'policy.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
  $oldNode=Join-Path $installation 'tars-agent-desktop.exe'
  $authorizationHelper=Join-Path $installation 'resources\tars-service\windows-update-authorization.mjs'
  $policyFile=Join-Path $installation 'resources\tars-service\update-trust.json'
  $previousFile=Join-Path $policyDirectory 'journal.json'
  # Electron is a GUI-subsystem executable: '&' can return without waiting
  # and leave LASTEXITCODE null. Capture a bounded helper response explicitly.
  $info=New-Object Diagnostics.ProcessStartInfo
  $info.FileName=$oldNode;$info.UseShellExecute=$false;$info.CreateNoWindow=$true
  $info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
  $info.EnvironmentVariables['ELECTRON_RUN_AS_NODE']='1'
  $info.Arguments=(@($authorizationHelper,$policyFile,$previousFile,$SignedManifest)|ForEach-Object {'"'+(($_ -replace '(\\*)"','$1$1\"') -replace '(\\+)$','$1$1')+'"'}) -join ' '
  $child=[Diagnostics.Process]::Start($info)
  try{
   $output=$child.StandardOutput.ReadToEndAsync();$errors=$child.StandardError.ReadToEndAsync()
   if(-not $child.WaitForExit(15000)){try{$child.Kill()}catch{};throw 'Publisher authorization timed out; installation is unchanged'}
   $authorizedText=$output.Result;$errorText=$errors.Result
   if($child.ExitCode -ne 0 -or $authorizedText.Length -gt 16384){throw 'Publisher authorization rejected the release; installation is unchanged'}
  }finally{$child.Dispose()}
  $authorized=$authorizedText|ConvertFrom-Json
  if(-not $authorized.release -or -not $authorized.authorization){throw 'Publisher authorization did not return a release'}
  Write-TarsUpdateJournal $policyDirectory $authorized.authorization
  $signedRelease=$authorized.release;$ArchiveSha256=$signedRelease.artifact.sha256
 }
 $recovery=Initialize-TarsUpdateRecovery $installation $state $InteractiveUser $suffix $identityHash 'staging'
 New-Item -ItemType Directory -Path $incoming | Out-Null
 Test-TarsUpdateCheckpoint 'staging'
 # Copy first into the protected directory, then hash and extract that exact snapshot.
 # A download being replaced in a user-writable directory cannot change accepted bytes.
 $snapshot=Join-Path $incoming 'payload.zip'
 $sourcePath=[IO.Path]::GetFullPath($Archive)
 if($sourcePath -notmatch '^[a-zA-Z]:\\' -or (Get-Item -LiteralPath $sourcePath).PSIsContainer -or (Get-Item -LiteralPath $sourcePath).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Update archive must be a regular local file'}
 $archiveInput=$null;$archiveOutput=$null
 try{
  $archiveInput=[IO.File]::Open($sourcePath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
  if(-not $archiveInput.CanSeek -or $archiveInput.Length -lt 1 -or $archiveInput.Length -gt 1073741824){throw 'Update archive exceeds its size limit'}
  if($signedRelease -and $archiveInput.Length -ne $signedRelease.artifact.bytes){throw 'Signed archive length mismatch'}
  $archiveOutput=[IO.File]::Open($snapshot,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $archiveInput.CopyTo($archiveOutput,1048576);$archiveOutput.Flush($true)
 }finally{if($archiveOutput){$archiveOutput.Dispose()};if($archiveInput){$archiveInput.Dispose()}}
 if($signedRelease -and (Get-Item -LiteralPath $snapshot).Length -ne $signedRelease.artifact.bytes){throw 'Signed archive length mismatch'}
 if((Get-FileHash -LiteralPath $snapshot -Algorithm SHA256).Hash -ne $ArchiveSha256){throw 'Update archive checksum mismatch'}
 $payload=Join-Path $incoming 'app';New-Item -ItemType Directory -Path $payload | Out-Null
 $zip=[IO.Compression.ZipFile]::OpenRead($snapshot)
 try{
  if($zip.Entries.Count -gt 100000){throw 'Update archive contains too many entries'}
  [long]$total=0
  foreach($entry in $zip.Entries){
   $total+=$entry.Length
   if($total -gt 4294967296){throw 'Update archive exceeds the extracted size limit'}
   $name=$entry.FullName.Replace('/','\')
   if(-not $name -or $name -match '[:\x00-\x1f]' -or [IO.Path]::IsPathRooted($name) -or @($name.Split('\') | Where-Object {$_ -in @('.','..') -or $_ -match '[ .]$'}).Count){throw 'Invalid update archive path'}
   $target=[IO.Path]::GetFullPath((Join-Path $payload $name))
   if(-not $target.StartsWith($payload+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Update archive escapes staging'}
   if($name.EndsWith('\')){[IO.Directory]::CreateDirectory($target)|Out-Null;continue}
   [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))|Out-Null
   $input=$entry.Open();$output=$null
   try{$output=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$input.CopyTo($output);$output.Flush($true)}
   finally{if($output){$output.Dispose()};$input.Dispose()}
  }
 }finally{$zip.Dispose()}
 foreach($relative in @('tars-agent-desktop.exe','resources\app.asar','resources\tars-runtime\manifest.json','resources\tars-install\windows-services.ps1','resources\tars-service\installation-health.mjs')){
  if(-not(Test-Path -LiteralPath (Join-Path $payload $relative) -PathType Leaf)){throw ('Update package is incomplete: '+$relative)}
 }
 if($signedRelease){
  $nextPolicy=Get-Content -LiteralPath (Join-Path $payload 'resources\tars-service\update-trust.json') -Raw|ConvertFrom-Json
  if($nextPolicy.schema -ne 1 -or $nextPolicy.channel -ne $signedRelease.channel -or $nextPolicy.installedSequence -ne $signedRelease.sequence -or -not $nextPolicy.trustedKeys){throw 'Signed archive has a different installed update policy'}
 }
 $recovery.journal.phase='prepared';Write-TarsUpdateJournal $recovery.directory $recovery.journal
 # The existing installer's ownership checks run before it changes registration.
 $servicesTouched=$true
 & $oldInstaller -Action Uninstall -InstallDirectory $installation
 StopInstalledProcesses
 Sync-TarsRecoveryRegistry 'SOFTWARE\Microsoft\Windows NT\CurrentVersion\Schedule\TaskCache'
 Sync-TarsRecoveryRegistry 'SYSTEM\CurrentControlSet\Services'
 Test-TarsUpdateCheckpoint 'services-stopped'
 Move-Item -LiteralPath $installation -Destination $backup;$oldMoved=$true
 Test-TarsUpdateCheckpoint 'old-moved'
 Move-Item -LiteralPath $payload -Destination $installation;$newMoved=$true
 Test-TarsUpdateCheckpoint 'new-moved'
 & (Join-Path $installation 'resources\tars-install\windows-services.ps1') -Action Install -InstallDirectory $installation -UserStateDirectory $state -InteractiveUser $InteractiveUser
 Sync-TarsInstalledRegistration $installation
 if((Get-FileHash -LiteralPath $identity -Algorithm SHA256).Hash -ne $identityHash){throw 'Update changed persistent workstation identity'}
 $recovery.journal.phase='committed';Write-TarsUpdateJournal $recovery.directory $recovery.journal
 Test-TarsUpdateCheckpoint 'committed'
 Remove-Item -LiteralPath $backup -Recurse -Force
 Remove-TarsUpdateRecovery $recovery.directory
 [pscustomobject]@{Updated=$true;AuthenticatedReady=$true;IdentityPreserved=$true;ArchiveSha256=$ArchiveSha256.ToLowerInvariant()}|ConvertTo-Json -Compress
}catch{
 $failure=$_
 if($recovery -and $recovery.journal.phase -eq 'committed'){
  $keepRecovery=$true
  throw ('Update is authenticated; deferred cleanup preserved for recovery: '+$failure.Exception.Message)
 }
 if($servicesTouched){
  try{
   if($newMoved){
    # Use the known old service-management code to reap any partially started update.
    & (Join-Path $backup 'resources\tars-install\windows-services.ps1') -Action Uninstall -InstallDirectory $installation
    StopInstalledProcesses
    RemoveStoppedInstallation
   }
   if($oldMoved){Move-Item -LiteralPath $backup -Destination $installation}
   & (Join-Path $installation 'resources\tars-install\windows-services.ps1') -Action Install -InstallDirectory $installation -UserStateDirectory $state -InteractiveUser $InteractiveUser
   if((Get-FileHash -LiteralPath $identity -Algorithm SHA256).Hash -ne $identityHash){throw 'Rollback identity verification failed'}
   if($recovery){Remove-TarsUpdateRecovery $recovery.directory}
   throw [InvalidOperationException]::new('Update failed; previous version restored and authenticated: '+$failure.Exception.Message,$failure.Exception)
  }catch{
   if($_.Exception.Message.StartsWith('Update failed; previous version restored and authenticated:')){throw}
   $keepRecovery=$true
   throw ('Update and rollback require recovery. Preserved installation backup: '+$backup+'; update error: '+$failure.Exception.Message+'; recovery error: '+$_.Exception.Message)
  }
 }
 if($recovery){
  try{Remove-TarsUpdateRecovery $recovery.directory}catch{$keepRecovery=$true;throw}
 }
 throw $failure
}finally{
 if($recovery){$recovery.lock.Dispose()}
 if($policyLock){$policyLock.Dispose()}
 if(-not $keepRecovery -and (Test-Path -LiteralPath $incoming)){Remove-Item -LiteralPath $incoming -Recurse -Force -ErrorAction SilentlyContinue}
}
