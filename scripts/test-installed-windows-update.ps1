param(
 [Parameter(Mandatory=$true)][string]$InstallDirectory,
 [Parameter(Mandatory=$true)][string]$UserStateDirectory,
 [Parameter(Mandatory=$true)][string]$InteractiveUser,
 [Parameter(Mandatory=$true)][string]$UpdateScript,
 [Parameter(Mandatory=$true)][string]$GoodArchive,
 [Parameter(Mandatory=$true)][string]$FailingArchive
)
$ErrorActionPreference='Stop'
if($env:TARS_TEST_OWNED_WINDOWS_VM -ne 'true' -or $env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){throw 'An explicitly owned Windows acceptance VM is required'}
$identity=Join-Path $UserStateDirectory 'access-token'
$originalHash=(Get-FileHash -LiteralPath $identity).Hash
$token=(Get-Content -LiteralPath $identity -Raw).Trim()
function Ready {
 try{(Invoke-RestMethod 'http://127.0.0.1:3190/control/api/status' -Headers @{Authorization=('Bearer '+$token)} -TimeoutSec 3).ok -eq $true}catch{$false}
}
function AssertPreserved {
 if((Get-FileHash -LiteralPath $identity).Hash -ne $originalHash){throw 'Update changed persistent identity'}
 if(-not(Ready)){throw 'Installed workstation is not authenticated/ready'}
 if((Get-Service TarsAgentNetwork).Status -ne 'Running'){throw 'Installed network service is not running'}
}
function Attempt([string]$archive,[string]$hash){
 & $UpdateScript -InstallDirectory $InstallDirectory -Archive $archive -ArchiveSha256 $hash -UserStateDirectory $UserStateDirectory -InteractiveUser $InteractiveUser
}
AssertPreserved
$goodHash=(Get-FileHash -LiteralPath $GoodArchive).Hash
$failed=$false
try{Attempt $GoodArchive ('0'*64)}catch{if($_.Exception.Message -notlike '*checksum mismatch*'){throw};$failed=$true}
if(-not $failed){throw 'Wrong checksum was accepted'}
AssertPreserved
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
foreach($case in @(@{Name='traversal';Entry='../TARS_UPDATE_MUST_NOT_ESCAPE.txt';Expected='Invalid update archive path'},@{Name='incomplete';Entry='readme.txt';Expected='Update package is incomplete'})){
 $path=Join-Path $env:TEMP ('tars-update-'+$case.Name+'-'+[Guid]::NewGuid().ToString('N')+'.zip')
 try{
  $zip=[IO.Compression.ZipFile]::Open($path,[IO.Compression.ZipArchiveMode]::Create)
  try{$entry=$zip.CreateEntry($case.Entry);$writer=New-Object IO.StreamWriter($entry.Open());try{$writer.Write('owned invalid archive')}finally{$writer.Dispose()}}finally{$zip.Dispose()}
  $rejected=$false
  try{Attempt $path (Get-FileHash -LiteralPath $path).Hash}catch{if(-not $_.Exception.Message.Contains($case.Expected)){throw};$rejected=$true}
  if(-not $rejected){throw ('Invalid archive accepted: '+$case.Name)}
  AssertPreserved
 }finally{Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue}
}
$failure=$null
try{Attempt $FailingArchive (Get-FileHash -LiteralPath $FailingArchive).Hash}catch{$failure=$_.Exception.Message}
if(-not $failure -or -not $failure.StartsWith('Update failed; previous version restored and authenticated:')){throw ('Expected authenticated rollback, got: '+$failure)}
AssertPreserved
Attempt $GoodArchive $goodHash
AssertPreserved
[pscustomobject]@{WrongChecksumRejected=$true;TraversalRejected=$true;IncompletePackageRejected=$true;ReadinessFailureRolledBack=$true;GoodUpdateAuthenticated=$true;IdentityPreserved=$true}|ConvertTo-Json -Compress
