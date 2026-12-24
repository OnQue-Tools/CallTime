; Windows Firewall: let the app in on every kind of network (private, public, domain), so Windows never
; asks at the first start, and the other OnQue apps on the network can reach this PC.
;
; A "Cancel" on Windows' own question in the past leaves a block rule for the program, and a block rule
; wins over any allow rule: every rule for this program is removed first, then one allow rule is added.
;
; Changing the firewall needs administrator rights. An install for all users already has them. An install
; for one user asks Windows once (the "Windows Command Processor" question): Yes sets the rule, No leaves
; things as they were and Windows asks at the first start, as before. A silent install never asks.

!macro customInstall
  UserInfo::GetAccountType
  Pop $0
  ${If} $0 == "Admin"
    nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name=all program="$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
    Pop $0
    nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="${PRODUCT_NAME}" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" enable=yes profile=any'
    Pop $0
  ${ElseIfNot} ${Silent}
    ClearErrors
    ExecShellWait "runas" "$SYSDIR\cmd.exe" '/c "netsh advfirewall firewall delete rule name=all program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" & netsh advfirewall firewall add rule name="${PRODUCT_NAME}" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" enable=yes profile=any"' SW_HIDE
    ClearErrors
  ${EndIf}
!macroend

; Taking the app off the PC takes its rule along (only where that needs no question).
!macro customUnInstall
  UserInfo::GetAccountType
  Pop $0
  ${If} $0 == "Admin"
    nsExec::Exec '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="${PRODUCT_NAME}" program="$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
    Pop $0
  ${EndIf}
!macroend
