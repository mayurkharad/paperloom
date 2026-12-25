; Lists Paperloom under "Open with" and Settings > Default apps. It never takes over as the PDF default: that stays the user's choice.
!ifndef BUILD_UNINSTALLER
  Var OldPdfClass
  !macro customInit
    ReadRegStr $OldPdfClass HKCU "Software\Classes\.pdf" ""
  !macroend
  !macro customInstall
    ${If} $OldPdfClass == ""
    ${OrIf} $OldPdfClass == "Paperloom PDF"
      DeleteRegValue SHELL_CONTEXT "Software\Classes\.pdf" ""
    ${Else}
      WriteRegStr SHELL_CONTEXT "Software\Classes\.pdf" "" "$OldPdfClass"
    ${EndIf}
    WriteRegStr SHELL_CONTEXT "Software\Paperloom\Capabilities" "ApplicationName" "Paperloom"
    WriteRegStr SHELL_CONTEXT "Software\Paperloom\Capabilities" "ApplicationDescription" "View, edit and convert PDF files"
    WriteRegStr SHELL_CONTEXT "Software\Paperloom\Capabilities\FileAssociations" ".pdf" "Paperloom PDF"
    WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "Paperloom" "Software\Paperloom\Capabilities"
  !macroend
!endif
!macro customUnInstall
  DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "Paperloom"
  DeleteRegKey SHELL_CONTEXT "Software\Paperloom"
!macroend
