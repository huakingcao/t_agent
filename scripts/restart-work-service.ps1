# Fixed current-user task only; no arbitrary commands, credentials or OS reboot.
$ErrorActionPreference='Stop'
$task=Get-ScheduledTask -TaskName 'TarsAgentLocal' -ErrorAction Stop
Stop-ScheduledTask -InputObject $task
Start-ScheduledTask -InputObject $task
