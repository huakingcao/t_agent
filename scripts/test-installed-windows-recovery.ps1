param(
 [Parameter(Mandatory=$true)][string]$InstallDirectory,
 [Parameter(Mandatory=$true)][string]$UserStateDirectory,
 [Parameter(Mandatory=$true)][string]$InteractiveUser
)
$ErrorActionPreference='Stop'
# Destructive crash injection is restricted to the disposable acceptance guest.
if($env:TARS_TEST_OWNED_WINDOWS_VM -ne 'true' -or $env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){
 throw 'An explicitly owned Windows acceptance VM is required'
}
$installation=[IO.Path]::GetFullPath($InstallDirectory)
$entry=Join-Path $installation 'resources\tars-service\desktop-service.mjs'
function Workers {
 Get-CimInstance Win32_Process | Where-Object {
  $_.Name -eq 'tars-agent-desktop.exe' -and $_.CommandLine -and $_.CommandLine.Contains($entry) -and $_.CommandLine -match ' workstation '
 }
}
$token=(Get-Content (Join-Path $UserStateDirectory 'access-token') -Raw).Trim()
if($token -notmatch '^[a-f0-9]{64}$'){throw 'Invalid acceptance workstation identity'}
$headers=@{Authorization="Bearer $token"}
function Ready {
 try{(Invoke-RestMethod 'http://127.0.0.1:3190/control/api/status' -Headers $headers -TimeoutSec 2).ok -eq $true}
 catch{$false}
}
& (Join-Path $installation 'resources\tars-install\windows-services.ps1') -Action Install -InstallDirectory $installation -UserStateDirectory $UserStateDirectory -InteractiveUser $InteractiveUser
if(-not(Ready)){throw 'Installed controller is not authenticated/ready'}
$observations=@()
foreach($attempt in @(1,2,3)){
 $worker=@(Workers);if($worker.Count -ne 1){throw 'Expected exactly one installed workstation'}
 $previous=$worker[0].ProcessId
 Stop-Process -Id $previous -Force
 $deadline=(Get-Date).AddSeconds(45);$recovered=$false
 while((Get-Date) -lt $deadline){
  Start-Sleep -Milliseconds 500
  $next=@(Workers)
  if($next.Count -eq 1 -and $next[0].ProcessId -ne $previous -and (Ready)){$recovered=$true;break}
 }
 if(-not $recovered){throw "Workstation crash recovery $attempt failed"}
 $observation=[pscustomobject]@{Retry=$attempt;Before=$previous;After=$next[0].ProcessId;Authenticated=$true}
 $observations+=$observation
 Write-Output ($observation|ConvertTo-Json -Compress)
}
$last=@(Workers);Stop-Process -Id $last[0].ProcessId -Force
# Wait longer than the largest configured backoff; exhaustion must remain stopped.
Start-Sleep -Seconds 22
if(@(Workers).Count -ne 0){throw 'Workstation exceeded its three-retry recovery budget'}
if((Get-ScheduledTask TarsAgentWorkstation).State -eq 'Running'){throw 'Exhausted launcher is still running'}
Start-ScheduledTask TarsAgentWorkstation
$deadline=(Get-Date).AddSeconds(45)
while(-not(Ready) -and (Get-Date) -lt $deadline){Start-Sleep -Milliseconds 500}
if(-not(Ready)){throw 'Explicit restart did not restore the controller'}
if((Get-Content (Join-Path $UserStateDirectory 'access-token') -Raw).Trim() -ne $token){throw 'Recovery changed workstation identity'}
[pscustomobject]@{Recovery=$observations;BudgetEnforced=$true;ExplicitRestart=$true;IdentityPreserved=$true}|ConvertTo-Json -Depth 6
