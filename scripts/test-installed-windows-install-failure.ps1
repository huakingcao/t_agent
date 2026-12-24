param(
 [Parameter(Mandatory=$true)][string]$InstallDirectory,
 [Parameter(Mandatory=$true)][string]$UserStateDirectory,
 [Parameter(Mandatory=$true)][string]$InteractiveUser,
 [Parameter(Mandatory=$true)][string]$Installer
)
$ErrorActionPreference='Stop'
if($env:TARS_TEST_OWNED_WINDOWS_VM -ne 'true' -or $env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){throw 'An explicitly owned Windows acceptance VM is required'}
$health=Join-Path $InstallDirectory 'resources\tars-service\installation-health.mjs'
$original=[IO.File]::ReadAllBytes($health)
$identity=(Get-FileHash -LiteralPath (Join-Path $UserStateDirectory 'access-token')).Hash
$failure=$null
try{
 & $Installer -Action Uninstall -InstallDirectory $InstallDirectory
 [IO.File]::WriteAllText($health,"throw new Error('OWNED_INITIAL_INSTALL_FAILURE');")
 try{& $Installer -Action Install -InstallDirectory $InstallDirectory -UserStateDirectory $UserStateDirectory -InteractiveUser $InteractiveUser}catch{$failure=$_.Exception.Message}
 if(-not $failure){throw 'Injected installation failure was not rejected'}
 if(Get-ScheduledTask TarsAgentWorkstation -ErrorAction SilentlyContinue){throw 'Failed first installation left a scheduled task'}
 if(Get-Service TarsAgentNetwork -ErrorAction SilentlyContinue){throw 'Failed first installation left a network service'}
 $launcher='"'+(Join-Path $InstallDirectory 'resources\tars-service\workstation-launch.vbs')+'"'
 $remaining=@(Get-CimInstance Win32_Process|Where-Object {
  ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($InstallDirectory+'\',[StringComparison]::OrdinalIgnoreCase)) -or
  ($_.Name -eq 'wscript.exe' -and $_.CommandLine -and $_.CommandLine.Trim().EndsWith($launcher,[StringComparison]::OrdinalIgnoreCase))
 })
 if($remaining.Count){throw 'Failed first installation left live application processes'}
}finally{
 [IO.File]::WriteAllBytes($health,$original)
 & $Installer -Action Install -InstallDirectory $InstallDirectory -UserStateDirectory $UserStateDirectory -InteractiveUser $InteractiveUser
}
if((Get-FileHash -LiteralPath (Join-Path $UserStateDirectory 'access-token')).Hash -ne $identity){throw 'Install failure/recovery changed identity'}
[pscustomobject]@{ReadinessFailureRejected=$true;NoOrphanTask=$true;NoOrphanService=$true;NoOrphanProcess=$true;RecoveryAuthenticated=$true;IdentityPreserved=$true}|ConvertTo-Json -Compress
