param([switch]$Start)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
if($project -match '[\r\n"]'){throw 'Unsupported workspace path'}
$node=(Get-Command node.exe -ErrorAction Stop).Source
$entry=Join-Path $project 'src\server.mjs'
$action=New-ScheduledTaskAction -Execute $node -Argument ('"'+$entry+'"') -WorkingDirectory $project
$user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
# Interactive logon, not SYSTEM/service session: desktop capture needs the signed-in user's desktop.
$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings=New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'TarsAgentLocal' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if($Start){Start-ScheduledTask -TaskName 'TarsAgentLocal'}
Write-Host 'Installed TarsAgentLocal for the current signed-in user. Keep Codex desktop open.'

$recoveryEntry=Join-Path $project 'src\service-control.mjs'
$recoveryAction=New-ScheduledTaskAction -Execute $node -Argument ('"'+$recoveryEntry+'"') -WorkingDirectory $project
Register-ScheduledTask -TaskName 'TarsAgentRecovery' -Action $recoveryAction -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if($Start){Start-ScheduledTask -TaskName 'TarsAgentRecovery'}
Write-Host 'Installed independent TarsAgentRecovery controller for the same interactive user.'
