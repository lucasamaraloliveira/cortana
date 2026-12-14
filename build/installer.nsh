!macro preInit
  SetRegView 64
!macroend

!macro customInit
  !ifndef BUILD_UNINSTALLER
    nsExec::ExecToStack 'taskkill /F /IM Cortana.exe'
    Pop $0
    Pop $1
  !endif
  ${if} $perUserInstallationFolder == ""
  ${andif} $perMachineInstallationFolder == ""
    StrCpy $INSTDIR "C:\Cortana"
  ${endif}
!macroend

!ifndef BUILD_UNINSTALLER
  !macro customInstall
    ${if} ${Silent}
      ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\Cortana.exe" "open" ""
    ${endif}
  !macroend

  !macro customFinishPage
    Function StartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd

    Function EnableCortanaAutoStart
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Cortana" '"$INSTDIR\Cortana.exe" --autostart'
    FunctionEnd

    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_TEXT "Executar a Cortana agora"
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
    !define MUI_FINISHPAGE_SHOWREADME
    !define MUI_FINISHPAGE_SHOWREADME_TEXT "Iniciar a Cortana automaticamente com o Windows"
    !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
    !define MUI_FINISHPAGE_SHOWREADME_FUNCTION "EnableCortanaAutoStart"
    !insertmacro MUI_PAGE_FINISH
  !macroend
!endif

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Cortana"
!macroend
