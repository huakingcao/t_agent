param([Parameter(Mandatory=$true)][string]$RecoveryScript,[Parameter(Mandatory=$true)][string]$InstallDirectory,[Parameter(Mandatory=$true)][string]$UserStateDirectory)
$ErrorActionPreference='Stop'
if($env:TARS_TEST_OWNED_WINDOWS_VM -ne 'true' -or $env:COMPUTERNAME -ne 'TARS-ACCEPTANCE'){throw 'An explicitly owned Windows acceptance VM is required'}
. $RecoveryScript -FunctionsOnly
$directory=Join-Path (Split-Path -Parent $InstallDirectory) ('.tars-journal-acceptance-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $directory|Out-Null
$identityHash=(Get-FileHash -LiteralPath (Join-Path $UserStateDirectory 'access-token') -Algorithm SHA256).Hash
$base=@{schema=1;transaction=[Guid]::NewGuid().ToString('N');installation=$InstallDirectory;state=$UserStateDirectory;owner='TARS-ACCEPTANCE\Administrator';identityHash=$identityHash;phase='prepared'}
$cases=0
try{
 Write-TarsUpdateJournal $directory $base
 $first=Read-TarsUpdateJournal $directory
 if($first.phase -ne 'prepared' -or $first.transaction -ne $base.transaction){throw 'Durable journal roundtrip failed'}
 $base.phase='committed';Write-TarsUpdateJournal $directory $base
 if((Read-TarsUpdateJournal $directory).phase -ne 'committed'){throw 'Atomic journal replacement failed'}
 foreach($mutation in @(@{schema=2},@{transaction='..\escape'},@{identityHash='bad'},@{phase='unknown'},@{installation='C:\Users\Public\untrusted'},@{state=$InstallDirectory},@{owner="invalid`nowner"})){
  $value=$base.Clone();foreach($key in $mutation.Keys){$value[$key]=$mutation[$key]}
  Write-TarsUpdateJournal $directory $value
  $rejected=$false;try{Read-TarsUpdateJournal $directory|Out-Null}catch{$rejected=$true}
  if(-not $rejected){throw 'Malformed recovery journal was accepted'};$cases++
 }
 [IO.File]::WriteAllText((Join-Path $directory 'journal.json'),('x'*17000))
 $rejected=$false;try{Read-TarsUpdateJournal $directory|Out-Null}catch{$rejected=$true}
 if(-not $rejected){throw 'Oversized recovery journal was accepted'};$cases++
 $acl=Get-Acl -LiteralPath $directory
 $originalAcl=$acl.Sddl
 try{
  $everyone=New-Object Security.Principal.SecurityIdentifier('S-1-1-0')
  $rule=New-Object Security.AccessControl.FileSystemAccessRule($everyone,'Modify','ContainerInherit,ObjectInherit','None','Allow')
  $acl.AddAccessRule($rule);Set-Acl -LiteralPath $directory -AclObject $acl
  $rejected=$false;try{Assert-TarsProtectedDirectory $directory}catch{$rejected=$true}
  if(-not $rejected){throw 'User-writable recovery directory was accepted'};$cases++
 }finally{$acl.SetSecurityDescriptorSddlForm($originalAcl);Set-Acl -LiteralPath $directory -AclObject $acl}
 [pscustomobject]@{DurableRoundtrip=$true;AtomicReplacement=$true;InvalidCasesRejected=$cases;IdentityUntouched=((Get-FileHash -LiteralPath (Join-Path $UserStateDirectory 'access-token') -Algorithm SHA256).Hash -eq $identityHash)}|ConvertTo-Json -Compress
}finally{Remove-Item -LiteralPath $directory -Recurse -Force}
