param(
 [Parameter(Mandatory=$true)][ValidateSet('Install','Uninstall')][string]$Action,
 [Parameter(Mandatory=$true)][string]$InstallDirectory
)
$ErrorActionPreference='Stop'
try {
 $installation=[IO.Path]::GetFullPath($InstallDirectory)
 $stateRoot=Join-Path $env:ProgramData 'TarsAgent/installer'
 $ownerFile=Join-Path $stateRoot 'installation-owner.json'
 $registration=Join-Path $installation 'resources/tars-service/service-registration.json'
 # Keep the original limited interactive owner across reinstall/upgrade, including
 # UAC elevation with a different administrator. No password is collected.
 $record=$null
 if(Test-Path -LiteralPath $registration){
  $old=Get-Content -LiteralPath $registration -Raw|ConvertFrom-Json
  if($old.schema -ne 1 -or $old.platform -ne 'win32'){throw 'Invalid installed service identity'}
  $record=@{schema=1;installation=$installation;owner=$old.owner;state=$old.workstationState}
 }elseif(Test-Path -LiteralPath $ownerFile){
  $record=Get-Content -LiteralPath $ownerFile -Raw|ConvertFrom-Json
  if($record.schema -ne 1 -or $record.installation -ne $installation){throw 'Existing HkAagent installation uses another location'}
 }
 if($Action -eq 'Install' -and -not $record){
  $sessionId=[Diagnostics.Process]::GetCurrentProcess().SessionId
  $owners=@(Get-CimInstance Win32_Process -Filter "Name='explorer.exe'" | Where-Object {$_.SessionId -eq $sessionId} | ForEach-Object {
   $identity=Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid
   if($identity.ReturnValue -eq 0){$identity.Sid}
  } | Select-Object -Unique)
  if($owners.Count -ne 1){throw 'Install from the Windows desktop of the account that will use HkAagent; no unique interactive desktop owner was found'}
  $profile=Get-CimInstance Win32_UserProfile | Where-Object {$_.SID -eq $owners[0] -and -not $_.Special}
  if(-not $profile -or -not [IO.Path]::IsPathRooted($profile.LocalPath)){throw 'Interactive user profile unavailable'}
  $record=@{schema=1;installation=$installation;owner=$owners[0];state=(Join-Path $profile.LocalPath 'AppData/Roaming/Tars Agent/workstation')}
 }
 if($record){
  # This record is administrative metadata only; it contains no pairing/API key.
  New-Item -ItemType Directory -Force $stateRoot|Out-Null
  & "$env:SystemRoot\System32\icacls.exe" $stateRoot '/inheritance:r' '/grant:r' '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'|Out-Null
  if($LASTEXITCODE -ne 0){throw 'Unable to protect installer identity'}
  [IO.File]::WriteAllText($ownerFile,($record|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
  $protectedRoot=[IO.Path]::GetFullPath([Environment]::GetFolderPath('ProgramFiles')).TrimEnd('\')+'\'
  if(-not $installation.StartsWith($protectedRoot,[StringComparison]::OrdinalIgnoreCase)){throw 'System installation must remain inside protected Program Files'}
  New-Item -Path 'HKLM:\SOFTWARE\HkAagent' -Force|Out-Null
  New-ItemProperty -Path 'HKLM:\SOFTWARE\HkAagent' -Name InstallLocation -Value $installation -PropertyType String -Force|Out-Null
 }
 $arguments=@{Action=$Action;InstallDirectory=$installation}
 if($Action -eq 'Install'){
  $sid=New-Object Security.Principal.SecurityIdentifier($record.owner)
  $arguments.InteractiveUser=$sid.Translate([Security.Principal.NTAccount]).Value
  $arguments.UserStateDirectory=$record.state
 }
 # SCM/Task Scheduler can report a transient not-found while an old service
 # finishes deletion. Retry only that idempotent uninstall, once; never hide
 # an ownership/permission error or replay installation side effects.
 for($attempt=0;$attempt -lt 2;$attempt++){
  try{& (Join-Path $installation 'resources/tars-install/windows-services.ps1') @arguments;break}
  catch{
   $notFound=$_.Exception.Message.Trim() -match '^(Not found|\u627e\u4e0d\u5230\u6307\u5b9a\u7684\u6587\u4ef6|\u7cfb\u7edf\u627e\u4e0d\u5230\u6307\u5b9a\u7684\u6587\u4ef6)[.\u3002]?$' -or $_.Exception.HResult -eq -2147024894
   if($Action -ne 'Uninstall' -or $attempt -ne 0 -or -not $notFound){throw}
   Write-Output 'An old service finished removal concurrently; checking uninstall once more.'
   Start-Sleep -Milliseconds 500
  }
 }
 if($Action -eq 'Uninstall'){
  function Wait-OwnedProcessExit($previous,[string]$path){
   $timer=[Diagnostics.Stopwatch]::StartNew()
   do{
    $live=Get-CimInstance Win32_Process -Filter ("ProcessId="+$previous.ProcessId)
    if(-not $live -or $live.CreationDate -ne $previous.CreationDate -or $live.ExecutablePath -ne $path){return $true}
    Start-Sleep -Milliseconds 100
   }while($timer.ElapsedMilliseconds -lt 5000)
   return $false
  }
  $executable=Join-Path $installation 'tars-agent-desktop.exe'
  foreach($process in @(Get-CimInstance Win32_Process -Filter "Name='tars-agent-desktop.exe'" | Where-Object {$_.ExecutablePath -eq $executable})){
   $current=Get-CimInstance Win32_Process -Filter ("ProcessId="+$process.ProcessId)
   if($current -and $current.CreationDate -eq $process.CreationDate -and $current.ExecutablePath -eq $executable){
    try{$result=Invoke-CimMethod -InputObject $current -MethodName Terminate}
    catch{
     # Closing Electron's main process also reaps renderer children. A child can
     # vanish after the identity check but before Terminate reaches WMI. Accept
     # that outcome only after verifying this exact process no longer exists.
     if(-not(Wait-OwnedProcessExit $current $executable)){throw}
     continue
    }
    if($result.ReturnValue -ne 0){
     if(-not(Wait-OwnedProcessExit $current $executable)){
      throw ('Unable to close the installed HkAagent application (process '+$current.ProcessId+', Windows code '+$result.ReturnValue+')')
     }
    }
   }
  }
 }
 Write-Output ('HkAagent '+$Action+' completed; saved pairing and user data retained.')
 exit 0
}catch{
 Write-Output ('HkAagent setup failed: '+$_.Exception.Message)
 exit 1
}
