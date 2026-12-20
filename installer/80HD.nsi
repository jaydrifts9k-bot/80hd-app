; 80HD Launcher installer (NSIS 3). Per-user install, no admin needed.
; makensis -DVERSION=1.7.0 -DSRC=<unpacked 80HD folder> -DOUT=<output exe> installer/80HD.nsi
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !error "Pass -DVERSION=x.y.z"
!endif
!define APP "80HD"
!define PUBLISHER "EightyHD"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\80HD"

Name "${APP}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\80HD"
InstallDirRegKey HKCU "Software\80HD" "InstallDir"
BrandingText "80HD ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "80HD Launcher"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "FileDescription" "80HD Launcher Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "GPL-3.0-or-later"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "80HD Launcher ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "This installs the 80HD Launcher with VODKA, VISE, the 80HD Mod Menu and the Car HUD.$\r$\n$\r$\nYou need your own copy of the game. Graphics runtimes (DLSS, FSR, XeSS) are downloaded from their publishers by the launcher.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_RUN "$INSTDIR\80HD.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open 80HD"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${SRC}\resources\LICENSE"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DirLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var Update

Function .onInit
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/UPDATE" $1
  ${IfNot} ${Errors}
    StrCpy $Update 1
  ${EndIf}
FunctionEnd

; Always install into a folder of its own, so the uninstaller can remove it whole.
Function DirLeave
  ${GetFileName} "$INSTDIR" $0
  StrCmp $0 "80HD" +2
  StrCpy $INSTDIR "$INSTDIR\80HD"
FunctionEnd

Section "80HD" Main
  SectionIn RO
  ; 80HD closes itself before an update; make sure no copy is left running.
  nsExec::Exec 'taskkill /IM 80HD.exe /F'
  Sleep 800
  SetOutPath "$INSTDIR"
  ; Program files from an older version that this one no longer has must not linger.
  RMDir /r "$INSTDIR\resources\app.asar.unpacked"
  Delete "$INSTDIR\resources\app.asar"
  SetOverwrite on
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall 80HD.exe"

  ${If} $Update != 1
    CreateShortcut "$SMPROGRAMS\80HD.lnk" "$INSTDIR\80HD.exe"
    CreateShortcut "$DESKTOP\80HD.lnk" "$INSTDIR\80HD.exe"
  ${EndIf}

  WriteRegStr HKCU "Software\80HD" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "80HD Launcher"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\80HD.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall 80HD.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall 80HD.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" $0
SectionEnd

Function .onInstSuccess
  ; An update from inside 80HD runs silently: open 80HD again when it is done.
  ${If} $Update == 1
    Exec '"$INSTDIR\80HD.exe"'
  ${EndIf}
FunctionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM 80HD.exe /F'
  Sleep 500
  Delete "$SMPROGRAMS\80HD.lnk"
  Delete "$DESKTOP\80HD.lnk"
  ${GetFileName} "$INSTDIR" $0
  StrCmp $0 "80HD" 0 +2
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\80HD"
  ; The game files hold the player's mods, scripts and downloaded runtimes: only remove them when asked.
  IfFileExists "$LOCALAPPDATA\80HD\VODKA\vodka.exe" 0 done
  IfSilent done
  MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "Also remove 80HD's game files?$\r$\n$\r$\n$LOCALAPPDATA\80HD$\r$\n$\r$\nThat folder has VODKA, VISE, your mods and scripts and the downloaded runtimes. Your saves, settings.ini and shader cache are not in it and stay either way." IDNO done
  RMDir /r "$LOCALAPPDATA\80HD"
  done:
SectionEnd
