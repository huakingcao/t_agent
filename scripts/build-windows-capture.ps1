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
# winvnc's resource script embeds the pinned noVNC git submodule even with HTTP disabled.
Checked 'git' @('-C',$upstream,'submodule','update','--init','--','3rdparty/noVNC')
$webSource=Join-Path $upstream '3rdparty/noVNC'
$webPin=((& git -C $upstream ls-tree HEAD '3rdparty/noVNC') -split '\s+')[2]
if((& git -C $webSource rev-parse HEAD).Trim() -ne $webPin){throw 'Capture web resource source pin mismatch'}
$webArchive=Join-Path $build 'novnc-source.tar'
Checked 'git' @('-C',$webSource,'archive','--format=tar','--output',$webArchive,$webPin)
New-Item (Join-Path $source '3rdparty/noVNC') -ItemType Directory -Force | Out-Null
Checked 'tar' @('-xf',$webArchive,'-C',(Join-Path $source '3rdparty/noVNC'))

# Namespace the native service and its private shared configuration. The normal
# user capture still uses its explicit -config file; standalone UltraVNC is preserved.
$servicePath=Join-Path $source 'winvnc/winvnc/UltraVNCService.cpp'
$serviceSource=[IO.File]::ReadAllText($servicePath)
foreach($pair in @(@('char UltraVNCService::service_name[256] = "uvnc_service";','char UltraVNCService::service_name[256] = "TarsAgentCapture";'),@('const char* SERVICE_CONFIG_SUBFOLDER = "\\UltraVNC";','const char* SERVICE_CONFIG_SUBFOLDER = "\\TarsAgent\\capture";'))){
 if(-not $serviceSource.Contains($pair[0])){throw 'Pinned native capture service identity changed'}
 $serviceSource=$serviceSource.Replace($pair[0],$pair[1])
}
[IO.File]::WriteAllText($servicePath,$serviceSource)

# Windows logo keys use extended scan codes (E0 5B/E0 5C). Without the
# extended flag Windows receives an ordinary scan code and Win+L/Win+R fail.
$keymapPath=Join-Path $source 'winvnc/winvnc/vnckeymap.cpp'
$keymap=[IO.File]::ReadAllText($keymapPath)
foreach($key in @('L','R')){
 $pattern='(\{\s*XK_Super_'+$key+'\s*,\s*VK_'+$key+'WIN\s*,\s*)0(\s*\})'
 if([regex]::Matches($keymap,$pattern).Count -ne 1){throw 'Pinned Windows logo key mapping changed'}
 $keymap=[regex]::Replace($keymap,$pattern,'${1}1${2}')
}
# Windows does not reliably honor a synthesized Win+L as a secure desktop
# transition. Handle only this chord with the documented interactive-session
# API; all other keys still pass through the original native key mapper.
$keyAnchor="  void keyEvent(rdr::U32 keysym, bool down, bool jap, bool unicode)"
$keyIndex=$keymap.IndexOf($keyAnchor)
if($keyIndex -lt 0){throw 'Pinned native key event entry changed'}
$keyBrace=$keymap.IndexOf('{',$keyIndex)
$lockChord=@'

    if (keysym == XK_Super_L) hkaLogoLeft = down;
    if (keysym == XK_Super_R) hkaLogoRight = down;
    if ((keysym == 'l' || keysym == 'L') && (hkaLogoLeft || hkaLogoRight)) {
      if (down) {
        // Mark the logo key as a used chord so its later release does not
        // open the Start menu after the user unlocks the computer.
        doKeyboardEvent('L', 0);
        doKeyboardEvent('L', KEYEVENTF_KEYUP);
        LockWorkStation();
      }
      return;
    }
'@
$keymap=$keymap.Insert($keyBrace+1,$lockChord)
$memberAnchor='  std::map<rdr::U32,rdr::U8> vkMap;'
if(-not $keymap.Contains($memberAnchor)){throw 'Pinned native key mapper members changed'}
$keymap=$keymap.Replace($memberAnchor,"  bool hkaLogoLeft = false;`r`n  bool hkaLogoRight = false;`r`n"+$memberAnchor)
[IO.File]::WriteAllText($keymapPath,$keymap)

# Limit the upstream password helper to this product's private INI and stdin.
# Authentication algorithms remain the pinned upstream implementation.
$iniPath=Join-Path $source 'setpasswd/setpasswd/inifile.cpp'
$ini=[IO.File]::ReadAllText($iniPath)
$anchor="IniFile::IniFile()`r`n{"
if(-not $ini.Contains($anchor)){$anchor="IniFile::IniFile()`n{"}
if(-not $ini.Contains($anchor)){throw 'Pinned INI constructor changed'}
$ini=$ini.Replace($anchor,$anchor+"`r`n    DWORD privateLength = GetEnvironmentVariableA(`"TARS_CAPTURE_INI`", myInifile, MAX_PATH);`r`n    if (privateLength >= MAX_PATH) ExitProcess(2);`r`n    if (privateLength > 0) return;")
[IO.File]::WriteAllText($iniPath,$ini)
$passwordPath=Join-Path $source 'setpasswd/setpasswd/setpasswd.cpp'
$passwordSource=[IO.File]::ReadAllText($passwordPath)
$anchor='IniFile myIniFile;'
if(-not $passwordSource.Contains($anchor)){throw 'Pinned password helper entry changed'}
$stdin=@'

    if (argc == 2 && strcmp(argv[1], "--stdin") == 0) {
        if (!getenv("TARS_CAPTURE_INI") || !fgets(passwd, sizeof(passwd), stdin)) return 2;
        passwd[strcspn(passwd, "\r\n")] = 0;
        if (strlen(passwd) != 8) return 2;
        vncEncryptPasswd(passwd, epasswd);
        return myIniFile.WritePassword(epasswd) ? 0 : 3;
    }
'@
$passwordSource=$passwordSource.Replace($anchor,$anchor+$stdin)
[IO.File]::WriteAllText($passwordPath,$passwordSource)
$vcpkg=if($env:VCPKG_INSTALLATION_ROOT){$env:VCPKG_INSTALLATION_ROOT}elseif($env:VCPKG_ROOT){$env:VCPKG_ROOT}else{throw 'Pinned vcpkg toolchain required'}
$env:VCPKG_ROOT=$vcpkg
$env:VCPKG_DISABLE_METRICS='1'
# The upstream CMake graph still references removed ZIP libraries and disables
# winvnc. Build the maintained native projects instead, preserving source pins.
$vswhere=Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
$msbuild=(& $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -find 'MSBuild/**/Bin/MSBuild.exe' | Select-Object -First 1)
if(-not $msbuild){throw 'Visual Studio MSBuild is required'}
$installation=(& $vswhere -latest -products '*' -requires Microsoft.Component.MSBuild -property installationPath)
$toolset=Get-ChildItem (Join-Path $installation 'MSBuild/Microsoft/VC/*/Platforms/x64/PlatformToolsets/v14*') -Directory | Sort-Object Name -Descending | Select-Object -First 1
if(-not $toolset){throw 'Installed MSVC platform toolset not found'}

$projects=@('winvnc/winvnc/winvnc.vcxproj','omnithread/omnithread.vcxproj','rdr/rdr.vcxproj','setpasswd/setpasswd/setpasswd.vcxproj')
foreach($relative in $projects){
 $project=Join-Path $source $relative
 $xml=[IO.File]::ReadAllText($project)
 $xml=[regex]::Replace($xml,'<PlatformToolset>[^<]+</PlatformToolset>','')
 $xml=[regex]::Replace($xml,'(?s)<PreBuildEvent>.*?</PreBuildEvent>|<PostBuildEvent>.*?</PostBuildEvent>','')
 [IO.File]::WriteAllText($project,$xml)
}
# The upstream buildtime pre-link step writes one directory above its project.
New-Item (Join-Path $source 'winvnc/x64/Release') -ItemType Directory -Force | Out-Null
Checked (Join-Path $vcpkg 'vcpkg.exe') @('integrate','install')
foreach($relative in @($projects[0],$projects[3])){
 Checked $msbuild @((Join-Path $source $relative),'/m:2','/p:Configuration=Release','/p:Platform=x64',('/p:PlatformToolset='+$toolset.Name),'/p:VcpkgEnableManifest=true',('/p:VcpkgManifestRoot='+$source+'/'),'/p:VcpkgTriplet=x64-windows-static','/p:VcpkgUseStatic=true','/verbosity:minimal')
}
if(Test-Path $output){Remove-Item $output -Recurse -Force};New-Item $output -ItemType Directory | Out-Null
foreach($name in @('winvnc.exe','setpasswd.exe')){
 $binary=Get-ChildItem $source -Recurse -Filter $name | Where-Object {$_.FullName -match 'Release'} | Select-Object -First 1
 if(-not $binary){throw "Missing capture component $name"}
 Copy-Item $binary.FullName $output
 Get-ChildItem $binary.Directory.FullName -Filter '*.dll' | ForEach-Object {Copy-Item $_.FullName $output -Force}
}
Copy-Item (Join-Path $source 'LICENSE') (Join-Path $output 'COPYING')
Copy-Item $archive (Join-Path $output 'corresponding-source.tar')
Copy-Item $webArchive (Join-Path $output 'corresponding-source-novnc.tar')
Set-Content (Join-Path $output 'MODIFICATIONS.txt') 'Build: maintained native MSBuild projects use installed toolset and pinned static vcpkg dependencies; upstream machine-specific pre/post build events removed. Password helper accepts TARS_CAPTURE_INI and --stdin to avoid shared UltraVNC configuration and command-line secrets. Native system service is named TarsAgentCapture and uses the private ProgramData/TarsAgent/capture configuration; source override includes UltraVNCService.cpp. Existing upstream authentication algorithms unchanged. Extract corresponding-source-novnc.tar into 3rdparty/noVNC, then apply included source-overrides onto corresponding-source.tar; reproduce with the public build-windows-capture.ps1 script.'
Add-Content (Join-Path $output 'MODIFICATIONS.txt') 'Windows logo keys in vnckeymap.cpp use the required extended scan-code flag. The authenticated native key mapper tracks the logo-key state and implements Win+L using the documented interactive-session LockWorkStation API; other shortcuts preserve ordinary RFB key-down/key-up behavior.'
foreach($relative in @('setpasswd/setpasswd/inifile.cpp','setpasswd/setpasswd/setpasswd.cpp','winvnc/winvnc/UltraVNCService.cpp','winvnc/winvnc/vnckeymap.cpp')+$projects){
 $destination=Join-Path $output ('source-overrides/'+$relative)
 New-Item (Split-Path $destination -Parent) -ItemType Directory -Force | Out-Null
 Copy-Item (Join-Path $source $relative) $destination
}
$files=@(Get-ChildItem $output -File -Recurse | ForEach-Object {@{name=$_.FullName.Substring($output.Length+1).Replace('\','/');bytes=$_.Length;sha256=(Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}})
@{source=$pin.repository;commit=$pin.commit;license=$pin.license;webResourcesCommit=$webPin;files=$files;interactiveAcceptance=$false} | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $output 'build.json') -Encoding utf8
Write-Output 'Built source-pinned Windows capture components with corresponding GPL source. Interactive desktop and application integration acceptance pending.'
