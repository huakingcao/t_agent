; Service setup is part of installation, never a user terminal command.
; Electron also hosts services. Avoid Builder's process-name-only termination;
; customUnInstall stops owned services and closes only the installed UI path.
!macro customCheckAppRunning
!macroend

!macro customInit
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
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\tars-install\windows-setup.ps1" -Action Install -InstallDirectory "$INSTDIR"'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP|MB_OK "HkAagent 服务安装未完成。请展开安装详情查看原因，修复后重新运行安装程序。原配对与用户数据保留。"
    Abort "HkAagent service installation failed ($0)"
  ${EndIf}
!macroend

!macro customUnInstall
  ${If} ${FileExists} "$INSTDIR\resources\tars-install\windows-setup.ps1"
    nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\resources\tars-install\windows-setup.ps1" -Action Uninstall -InstallDirectory "$INSTDIR"'
    Pop $0
    ${If} $0 != 0
      MessageBox MB_ICONSTOP|MB_OK "HkAagent 服务未能安全停止，卸载已中止。请查看详情并重试；配对数据保留。"
      Abort "HkAagent service removal failed ($0)"
    ${EndIf}
  ${EndIf}
!macroend
