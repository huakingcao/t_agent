param([string]$Context,[string]$Workspace,[string]$Codex,[string]$Pipe,[switch]$InstallTask)
$ErrorActionPreference='Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
& npm.cmd ci
if($LASTEXITCODE -ne 0){throw 'npm ci failed'}
$arguments=@('scripts/setup.mjs')
if($Context){$arguments+=@('--context',$Context)}
if($Workspace){$arguments+=@('--root',$Workspace)}
if($Codex){$arguments+=@('--codex',$Codex)}
if($Pipe){$arguments+=@('--pipe',$Pipe)}
& node @arguments
if($LASTEXITCODE -ne 0){throw 'Setup failed'}
if($InstallTask){& (Join-Path $PSScriptRoot 'install-windows-task.ps1') -Start}
else {Write-Host 'Ready. Run scripts/start.ps1; keep Codex desktop open.'}
