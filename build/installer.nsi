; Panda Windows installer (per-user, no admin rights).
;
; Built by scripts/make-installer.mjs from the packaged app in dist/win-unpacked.
; This is the Wine-free path: makensis runs natively on Linux, macOS or Windows.
; (On Windows, `npm run dist:win` builds electron-builder's own installer instead.)
;
; Defines passed in by the build script:
;   VERSION    e.g. 0.1.0
;   APPDIR     the packaged app folder (dist/win-unpacked)
;   OUTFILE    path of the installer to write
;   FILELIST   generated .nsh with the REMOVE_APP_FILES macro (exactly what we install)
;   BUILDDIR   this folder (icons and bitmaps)

Unicode true
ManifestDPIAware true
ManifestSupportedOS all

!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "${FILELIST}"

!define APP_NAME "Panda"
!define APP_EXE "Panda.exe"
!define APP_ID "app.panda.desktop"
!define UNINSTALLER "Uninstall Panda.exe"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"

Name "${APP_NAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
InstallDirRegKey HKCU "Software\${APP_NAME}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APP_NAME} ${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "FileDescription" "${APP_NAME} installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "${APP_NAME}"
VIAddVersionKey "LegalCopyright" "${APP_NAME}"

; ---------------------------------------------------------------- pages

!define MUI_ICON "${BUILDDIR}\icon.ico"
!define MUI_UNICON "${BUILDDIR}\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${BUILDDIR}\installer-sidebar.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${BUILDDIR}\installer-sidebar.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${BUILDDIR}\installer-header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "${BUILDDIR}\installer-header.bmp"
!define MUI_ABORTWARNING

!define MUI_WELCOMEPAGE_TITLE "Install Panda"
!define MUI_WELCOMEPAGE_TEXT "Panda is a small desktop buddy for picking up where you left off.$\r$\n$\r$\nIt installs just for you, so no administrator rights are needed. Your notes stay on this computer.$\r$\n$\r$\nIf Panda is already running, it will be closed and updated."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "Panda is installed"
!define MUI_FINISHPAGE_TEXT "Panda will sit in the bottom-right corner of your screen.$\r$\n$\r$\nPress Ctrl+Shift+Space (or click the panda) to drop a thought. Panda also lives in the system tray."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Start Panda now"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; ---------------------------------------------------------------- helpers

; Close a running Panda so its files can be replaced or removed.
!macro CLOSE_PANDA
  nsExec::Exec '"$SYSDIR\taskkill.exe" /IM ${APP_EXE} /F'
  Pop $0
  StrCmp $0 "0" 0 +2
    Sleep 1000
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Panda needs 64-bit Windows 10 or 11." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------- install

Section "Panda" SecMain
  SectionIn RO
  !insertmacro CLOSE_PANDA

  SetOutPath "$INSTDIR"
  ; Remove the previous version's app files (only the ones Panda installs) so nothing stale lingers.
  !insertmacro REMOVE_APP_FILES
  File /r "${APPDIR}\*.*"

  WriteUninstaller "$INSTDIR\${UNINSTALLER}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0

  WriteRegStr HKCU "Software\${APP_NAME}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\${UNINSTALLER}"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\${UNINSTALLER}" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" $0
SectionEnd

; ---------------------------------------------------------------- uninstall

Section "Uninstall"
  !insertmacro CLOSE_PANDA

  ; Only remove what the installer put there, never the whole folder,
  ; so a custom install location can't take anything else with it.
  !insertmacro REMOVE_APP_FILES
  Delete "$INSTDIR\${UNINSTALLER}"
  RMDir "$INSTDIR"

  Delete "$SMPROGRAMS\${APP_NAME}.lnk"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\${APP_NAME}"
  ; "Start Panda when I sign in" (Electron names the Run value after the AppUserModelID)
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"

  ; Notes and settings in %APPDATA%\Panda are kept on purpose, so a reinstall picks up where you left off.
SectionEnd
