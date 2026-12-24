$ErrorActionPreference='Stop'
if($env:OS -ne 'Windows_NT'){throw 'Windows build host required'}
$root=Split-Path $PSScriptRoot -Parent
$pin=Get-Content (Join-Path $root 'config/windows-capture.json') -Raw | ConvertFrom-Json
$upstream=Join-Path $root '.state/upstream/ultravnc'
$source=Join-Path $root '.state/windows-capture-source'
$build=Join-Path $root '.state/windows-capture-build'
$output=Join-Path $root '.state/windows-capture-runtime'
function Checked([string]$program,[string[]]$arguments){& $program @arguments;if($LASTEXITCODE -ne 0){throw "$program failed ($LASTEXITCODE)"}}
if(-not(Test-Path (Join-Path $upstream '.git'))){
 New-Item (Split-Path $upstream -Parent) -ItemType Directory -Force | Out-Null
 Checked 'git' @('clone','--no-checkout',$pin.repository,$upstream)
 Checked 'git' @('-C',$upstream,'checkout','--detach',$pin.commit)
}
if((& git -C $upstream rev-parse HEAD).Trim() -ne $pin.commit){throw 'Capture source pin mismatch'}
if((& git -C $upstream status --porcelain)){throw 'Capture source must be clean'}
New-Item $build -ItemType Directory -Force | Out-Null
$archive=Join-Path $build 'source.tar';Checked 'git' @('-C',$upstream,'archive','--format=tar','--output',$archive,$pin.commit)
if(Test-Path $source){Remove-Item $source -Recurse -Force};New-Item $source -ItemType Directory | Out-Null
Checked 'tar' @('-xf',$archive,'-C',$source)
# Upstream's CMake version probe expects its manifest next to CMakeLists.txt.
Copy-Item (Join-Path $source 'vcpkg.json') (Join-Path $source 'cmake/vcpkg.json')
Copy-Item (Join-Path $source 'vcpkg-configuration.json') (Join-Path $source 'cmake/vcpkg-configuration.json')
$vcpkg=if($env:VCPKG_INSTALLATION_ROOT){$env:VCPKG_INSTALLATION_ROOT}elseif($env:VCPKG_ROOT){$env:VCPKG_ROOT}else{throw 'Pinned vcpkg toolchain required'}
$env:VCPKG_ROOT=$vcpkg
$env:VCPKG_DISABLE_METRICS='1'
Checked 'cmake' @('-S',(Join-Path $source 'cmake'),'-B',$build,'-A','x64',('-DCMAKE_TOOLCHAIN_FILE='+$vcpkg+'/scripts/buildsystems/vcpkg.cmake'),'-DVCPKG_TARGET_TRIPLET=x64-windows')
Checked 'cmake' @('--build',$build,'--config','Release','--target','winvnc','setpasswd','--parallel','2')
if(Test-Path $output){Remove-Item $output -Recurse -Force};New-Item $output -ItemType Directory | Out-Null
foreach($name in @('winvnc.exe','setpasswd.exe')){
 $binary=Get-ChildItem $build -Recurse -Filter $name | Where-Object {$_.FullName -match 'Release'} | Select-Object -First 1
 if(-not $binary){throw "Missing capture component $name"}
 Copy-Item $binary.FullName $output
 Get-ChildItem $binary.Directory.FullName -Filter '*.dll' | ForEach-Object {Copy-Item $_.FullName $output -Force}
}
Copy-Item (Join-Path $source 'LICENSE') (Join-Path $output 'COPYING')
Copy-Item $archive (Join-Path $output 'corresponding-source.tar')
Set-Content (Join-Path $output 'MODIFICATIONS.txt') 'Build layout only: root vcpkg manifests copied into cmake for its version and dependency probe. No upstream capture, input or authentication implementation modified.'
$files=@(Get-ChildItem $output -File | ForEach-Object {@{name=$_.Name;bytes=$_.Length;sha256=(Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}})
@{source=$pin.repository;commit=$pin.commit;license=$pin.license;files=$files;interactiveAcceptance=$false} | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $output 'build.json') -Encoding utf8
Write-Output 'Built source-pinned Windows capture components with corresponding GPL source. Interactive desktop and application integration acceptance pending.'
