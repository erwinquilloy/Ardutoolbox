; Ardutoolbox installer tweak.
;
; electron-builder's per-user setup resolves the default install folder with a
; System::Call to SHGetKnownFolderPath that reads a fixed 1024-wchar buffer from
; a short string. On a fresh install (no remembered InstallLocation) that read can
; run off the allocation and the installer dies with an access violation inside
; System.dll before it writes the Add/Remove Programs entry. Seed the location
; first so that code path is never taken.
!macro preInit
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $0 == ""
    WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\${APP_FILENAME}"
  ${EndIf}
!macroend
