$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
Set-Location $project
$env:HAPPY_HOME_DIR=Join-Path $project '.state\happy'
$env:HAPPY_LOCAL_CORE_ROOT=$project
if(-not $env:CODEX_HOME){$env:CODEX_HOME=Join-Path $env:USERPROFILE '.codex'}
& node (Join-Path $project 'src\server.mjs')
if($LASTEXITCODE -ne 0){throw "Tars Agent exited: $LASTEXITCODE"}
