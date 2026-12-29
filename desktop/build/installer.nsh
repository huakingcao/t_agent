; Service setup is part of installation, never a user terminal command.
!include LogicLib.nsh
!include FileFunc.nsh
!include x64.nsh
!macro HkSelectNativePowerShell
  ${If} ${RunningX64}
    StrCpy $2 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  ${Else}
    StrCpy $2 "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
  ${EndIf}
!macroend
; Electron also hosts services. Avoid Builder's process-name-only termination;
; customUnInstall stops owned services and closes only the installed UI path.
!macro customCheckAppRunning
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "安装 HkAagent"
  !define MUI_WELCOMEPAGE_TEXT "安装向导将安装完整程序、配置开机服务并创建快捷方式。$\r$\n$\r$\n完成后在应用中登录私有网络并与手机配对。Windows 远程桌面无需安装 Codex。$\r$\n$\r$\n升级保留原配对和用户数据。安装需要一次管理员授权。"
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_PRE HkPrepareInstallation
!macroend

!ifndef BUILD_UNINSTALLER
Function HkPrepareInstallation
  ; Legacy ZIP has no registered uninstaller. Stop its verified owned services
  ; before extraction, with the new owner-preserving wrapper staged separately.
  ${If} ${FileExists} "$INSTDIR\resources\tars-install\windows-services.ps1"
    InitPluginsDir
    File /oname=$PLUGINSDIR\hkaagent-setup.ps1 "${BUILD_RESOURCES_DIR}\..\install\windows-setup.ps1"
    !insertmacro HkSelectNativePowerShell
    nsExec::ExecToStack '"$2" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\hkaagent-setup.ps1" -Action Uninstall -InstallDirectory "$INSTDIR"'
    Pop $0
    Pop $1
    DetailPrint "$1"
    ${If} $0 != 0
      MessageBox MB_ICONSTOP|MB_OK "无法安全停止原安装，升级未开始。$\r$\n$\r$\n$1"
      ; Abort inside a page PRE callback skips the page and can reach Finish.
      ; This is a failed upgrade, so leave the installer with a nonzero status.
      SetErrorLevel 1
      Quit
    ${EndIf}
  ${EndIf}
FunctionEnd
!endif

!macro customInit
  SetDetailsView show
  ReadRegStr $0 HKLM "SOFTWARE\HkAagent" "InstallLocation"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
  ${EndIf}
  ; Old ZIP installations have SCM identity but no Builder uninstall registry.
  ; Keep their protected location so the checked service owner stays unchanged.
  ReadRegStr $0 HKLM "SYSTEM\CurrentControlSet\Services\TarsAgentNetwork" "ImagePath"
  ${If} $0 != ""
    StrCpy $1 $0 1
    ${If} $1 == '$\"'
      StrCpy $0 $0 -1 1
    ${EndIf}
    ${GetFileName} "$0" $1
    ${If} $1 == "tars-agent-network.exe"
      ${GetParent} "$0" $0
      ${GetParent} "$0" $0
      ${GetParent} "$0" $0
      ${GetParent} "$0" $0
      ${If} ${FileExists} "$0\resources\tars-install\windows-services.ps1"
        StrCpy $INSTDIR $0
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
!macro customInstall
  DetailPrint "HkAagent: registering automatic desktop and network services..."
  !insertmacro HkSelectNativePowerShell
  nsExec::ExecToStack '"$2" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\tars-install\windows-setup.ps1" -Action Install -InstallDirectory "$INSTDIR"'
  Pop $0
  Pop $1
  DetailPrint "$1"
  ${If} $0 != 0
    MessageBox MB_ICONSTOP|MB_OK "HkAagent 服务安装未完成。原配对与用户数据保留，请修复后重试。$\r$\n$\r$\n$1"
    Abort "HkAagent service installation failed ($0)"
  ${EndIf}
!macroend

!macro customUnInstall
  ${If} ${FileExists} "$INSTDIR\resources\tars-install\windows-setup.ps1"
    !insertmacro HkSelectNativePowerShell
    nsExec::ExecToStack '"$2" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\tars-install\windows-setup.ps1" -Action Uninstall -InstallDirectory "$INSTDIR"'
    Pop $0
    Pop $1
    DetailPrint "$1"
    ${If} $0 != 0
      MessageBox MB_ICONSTOP|MB_OK "HkAagent 服务未能安全停止，卸载已中止；配对数据保留。$\r$\n$\r$\n$1"
      Abort "HkAagent service removal failed ($0)"
    ${EndIf}
  ${EndIf}
!macroend
