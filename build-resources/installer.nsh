; Spread AI NSIS lifecycle hook.
;
; electron-builder 默认 CHECK_APP_RUNNING 会把 $INSTDIR 下任意存活进程都视为应用未关闭。
; Spread AI 正式版会把后端 sidecar 放在 resources\backend 下，如果托盘退出或旧安装器
; 留下了 spread-ai-runtime.exe，重装时会误提示“Spread AI 无法关闭”。
; 这里按产品实际进程模型，只处理当前安装目录下的 Spread AI.exe 与后端 sidecar。
;
; 独立诊断日志写入 $TEMP\spread-ai-installer-diagnostics.log，用于定位安装器关闭进程失败的事实证据。

!include "getProcessInfo.nsh"
Var pid
Var SpreadAiPowerShellPath
Var SpreadAiInstallerLogPath
Var SpreadAiLogHandle
Var SpreadAiNsExecExitCode
Var SpreadAiStopForceFlag

!macro spreadAiEnsureLogPath
  StrCmp $SpreadAiInstallerLogPath "" 0 +2
  StrCpy $SpreadAiInstallerLogPath "$TEMP\spread-ai-installer-diagnostics.log"
!macroend

!macro spreadAiLog _MESSAGE
  !insertmacro spreadAiEnsureLogPath
  ClearErrors
  FileOpen $SpreadAiLogHandle "$SpreadAiInstallerLogPath" a
  IfErrors +3
  FileWrite $SpreadAiLogHandle "${_MESSAGE}$\r$\n"
  FileClose $SpreadAiLogHandle
!macroend

!macro preInit
  StrCpy $SpreadAiInstallerLogPath "$TEMP\spread-ai-installer-diagnostics.log"
  ClearErrors
  FileOpen $SpreadAiLogHandle "$SpreadAiInstallerLogPath" w
  IfErrors +2
  FileClose $SpreadAiLogHandle
  !insertmacro spreadAiLog "---- installer preInit ----"
  !insertmacro spreadAiLog "preInit INSTDIR=$INSTDIR TEMP=$TEMP EXEDIR=$EXEDIR"
!macroend

!macro spreadAiWriteProcessSnapshot _LABEL
  !insertmacro spreadAiEnsureLogPath
  StrCmp $SpreadAiPowerShellPath "" 0 +2
  StrCpy $SpreadAiPowerShellPath "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
  nsExec::Exec `"$SpreadAiPowerShellPath" -NoProfile -ExecutionPolicy Bypass -Command "$$ErrorActionPreference = 'SilentlyContinue'; $$logPath = '$SpreadAiInstallerLogPath'; $$installDir = [System.IO.Path]::GetFullPath('$INSTDIR').TrimEnd('\'); $$appPath = [System.IO.Path]::Combine($$installDir, '${APP_EXECUTABLE_FILENAME}'); $$backendDir = [System.IO.Path]::Combine($$installDir, 'resources\backend') + [System.IO.Path]::DirectorySeparatorChar; Add-Content -LiteralPath $$logPath -Encoding UTF8 -Value ('[' + (Get-Date).ToString('o') + '] snapshot=${_LABEL} installDir=' + $$installDir + ' appPath=' + $$appPath + ' backendDir=' + $$backendDir); $$processes = @(Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.Path -and ($$_.Path.Equals($$appPath, [System.StringComparison]::OrdinalIgnoreCase) -or $$_.Path.StartsWith($$backendDir, [System.StringComparison]::OrdinalIgnoreCase)) } | Sort-Object ProcessId); Add-Content -LiteralPath $$logPath -Encoding UTF8 -Value ('[' + (Get-Date).ToString('o') + '] snapshot=${_LABEL} matchCount=' + $$processes.Count); foreach ($$p in $$processes) { Add-Content -LiteralPath $$logPath -Encoding UTF8 -Value ('[' + (Get-Date).ToString('o') + '] snapshot=${_LABEL} pid=' + $$p.ProcessId + ' ppid=' + $$p.ParentProcessId + ' name=' + $$p.Name + ' path=' + $$p.Path + ' created=' + $$p.CreationDate + ' cmd=' + $$p.CommandLine) }"`
  Pop $SpreadAiNsExecExitCode
  !insertmacro spreadAiLog "process snapshot ${_LABEL} exitCode=$SpreadAiNsExecExitCode"
!macroend

!macro spreadAiWriteExtractFailureDetails _LABEL
  !insertmacro spreadAiEnsureLogPath
  StrCmp $SpreadAiPowerShellPath "" 0 +2
  StrCpy $SpreadAiPowerShellPath "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
  nsExec::Exec `"$SpreadAiPowerShellPath" -NoProfile -ExecutionPolicy Bypass -Command "$$ErrorActionPreference = 'Continue'; $$logPath = '$SpreadAiInstallerLogPath'; $$sourceDir = [System.IO.Path]::GetFullPath('$PLUGINSDIR\7z-out'); $$targetDir = [System.IO.Path]::GetFullPath('$OUTDIR'); function Write-Log([string]$$message) { Add-Content -LiteralPath $$logPath -Encoding UTF8 -Value ('[' + (Get-Date).ToString('o') + '] extractFailure=${_LABEL} ' + $$message) }; Write-Log ('sourceDir=' + $$sourceDir + ' targetDir=' + $$targetDir + ' instDir=$INSTDIR'); $$identity = [Security.Principal.WindowsIdentity]::GetCurrent(); $$principal = New-Object Security.Principal.WindowsPrincipal($$identity); Write-Log ('user=' + $$identity.Name + ' isAdmin=' + $$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)); $$sourceFiles = @(Get-ChildItem -LiteralPath $$sourceDir -Recurse -File -ErrorAction SilentlyContinue); Write-Log ('sourceFileCount=' + $$sourceFiles.Count + ' targetExists=' + (Test-Path -LiteralPath $$targetDir -PathType Container)); $$probePath = Join-Path $$targetDir ('.spread-ai-installer-write-probe-' + [Guid]::NewGuid().ToString('N') + '.tmp'); try { [System.IO.File]::WriteAllText($$probePath, 'probe'); Remove-Item -LiteralPath $$probePath -Force -ErrorAction Stop; Write-Log 'targetRootWriteProbe=ok' } catch { Write-Log ('targetRootWriteProbe=failed type=' + $$_.Exception.GetType().FullName + ' message=' + $$_.Exception.Message) }; $$blocked = 0; foreach ($$source in $$sourceFiles) { $$relative = $$source.FullName.Substring($$sourceDir.Length).TrimStart([char]92,[char]47); $$target = Join-Path $$targetDir $$relative; if (Test-Path -LiteralPath $$target -PathType Leaf) { $$item = Get-Item -LiteralPath $$target -Force -ErrorAction SilentlyContinue; try { $$stream = [System.IO.File]::Open($$target, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None); $$stream.Close() } catch { $$blocked++; Write-Log ('blockedTarget=' + $$target + ' relative=' + $$relative + ' attrs=' + $$item.Attributes + ' length=' + $$item.Length + ' errorType=' + $$_.Exception.GetType().FullName + ' message=' + $$_.Exception.Message); if ($$blocked -ge 50) { break } } } }; Write-Log ('blockedTargetCountLogged=' + $$blocked)"`
  Pop $SpreadAiNsExecExitCode
  !insertmacro spreadAiLog "extract failure details ${_LABEL} exitCode=$SpreadAiNsExecExitCode"
!macroend

!macro spreadAiFindInstalledProcesses _RESULT _APP_RESULT
  !insertmacro spreadAiWriteProcessSnapshot "before-find"
  nsExec::Exec `"$PowerShellPath" -NoProfile -ExecutionPolicy Bypass -Command "$$ErrorActionPreference = 'SilentlyContinue'; $$installDir = [System.IO.Path]::GetFullPath('$INSTDIR').TrimEnd('\'); $$appPath = [System.IO.Path]::Combine($$installDir, '${APP_EXECUTABLE_FILENAME}'); $$backendDir = [System.IO.Path]::Combine($$installDir, 'resources\backend') + [System.IO.Path]::DirectorySeparatorChar; $$processes = @(Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.Path -and ($$_.Path.Equals($$appPath, [System.StringComparison]::OrdinalIgnoreCase) -or $$_.Path.StartsWith($$backendDir, [System.StringComparison]::OrdinalIgnoreCase)) }); $$appProcesses = @($$processes | Where-Object { $$_.Path.Equals($$appPath, [System.StringComparison]::OrdinalIgnoreCase) }); if ($$appProcesses.Count -gt 0) { exit 10 } elseif ($$processes.Count -gt 0) { exit 0 } else { exit 1 }"`
  Pop ${_RESULT}
  !insertmacro spreadAiLog "find rawResult=${_RESULT}"
  StrCpy ${_APP_RESULT} 0
  ${if} ${_RESULT} == 10
    StrCpy ${_RESULT} 0
    StrCpy ${_APP_RESULT} 1
  ${endIf}
  !insertmacro spreadAiLog "find normalizedResult=${_RESULT} appResult=${_APP_RESULT}"
!macroend

!macro spreadAiStopInstalledProcesses _FORCE
  ${if} ${_FORCE} == 1
    StrCpy $SpreadAiStopForceFlag "True"
  ${else}
    StrCpy $SpreadAiStopForceFlag "False"
  ${endIf}
  !insertmacro spreadAiLog "stop begin force=$SpreadAiStopForceFlag"
  !insertmacro spreadAiWriteProcessSnapshot "before-stop-force-$SpreadAiStopForceFlag"
  nsExec::Exec `"$PowerShellPath" -NoProfile -ExecutionPolicy Bypass -Command "$$ErrorActionPreference = 'SilentlyContinue'; $$logPath = '$SpreadAiInstallerLogPath'; $$force = [System.Boolean]::Parse('$SpreadAiStopForceFlag'); $$installDir = [System.IO.Path]::GetFullPath('$INSTDIR').TrimEnd('\'); $$appPath = [System.IO.Path]::Combine($$installDir, '${APP_EXECUTABLE_FILENAME}'); $$backendDir = [System.IO.Path]::Combine($$installDir, 'resources\backend') + [System.IO.Path]::DirectorySeparatorChar; $$targets = @(Get-CimInstance -ClassName Win32_Process | Where-Object { $$_.Path -and ($$_.Path.Equals($$appPath, [System.StringComparison]::OrdinalIgnoreCase) -or $$_.Path.StartsWith($$backendDir, [System.StringComparison]::OrdinalIgnoreCase)) } | Sort-Object ProcessId); Add-Content -LiteralPath $$logPath -Encoding UTF8 -Value ('[' + (Get-Date).ToString('o') + '] stop command force=' + $$force + ' targetCount=' + $$targets.Count); foreach ($$p in $$targets) { Add-Content -LiteralPath $$logPath -Encoding UTF8 -Value ('[' + (Get-Date).ToString('o') + '] stop target pid=' + $$p.ProcessId + ' ppid=' + $$p.ParentProcessId + ' name=' + $$p.Name + ' path=' + $$p.Path); try { Stop-Process -Id $$p.ProcessId -Force:$$force -ErrorAction Stop; Add-Content -LiteralPath $$logPath -Encoding UTF8 -Value ('[' + (Get-Date).ToString('o') + '] stop issued pid=' + $$p.ProcessId) } catch { Add-Content -LiteralPath $$logPath -Encoding UTF8 -Value ('[' + (Get-Date).ToString('o') + '] stop error pid=' + $$p.ProcessId + ' message=' + $$_.Exception.Message) } }"`
  Pop $SpreadAiNsExecExitCode
  !insertmacro spreadAiLog "stop command exitCode=$SpreadAiNsExecExitCode force=$SpreadAiStopForceFlag"
  !insertmacro spreadAiWriteProcessSnapshot "after-stop-force-$SpreadAiStopForceFlag"
!macroend

!macro customCheckAppRunning
  !insertmacro spreadAiEnsureLogPath
  !insertmacro spreadAiLog "---- customCheckAppRunning enter ----"
  !insertmacro spreadAiLog "INSTDIR=$INSTDIR APP_EXECUTABLE_FILENAME=${APP_EXECUTABLE_FILENAME} PowerShellPath=$PowerShellPath"
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro spreadAiLog "PowerShell availability result=$IsPowerShellAvailable"
  ${if} $IsPowerShellAvailable != 0
    # PowerShell 不可用时退回 electron-builder 默认检查，保持安装器基本行为。
    !insertmacro spreadAiLog "PowerShell unavailable; fallback to _CHECK_APP_RUNNING"
    !insertmacro _CHECK_APP_RUNNING
  ${else}
    StrCpy $R1 0
    !insertmacro spreadAiFindInstalledProcesses $R0 $R2
    ${if} $R0 == 0
      ${if} $R2 == 1
        !insertmacro spreadAiLog "app process detected; showing appRunning prompt"
        MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK spreadAiStopProcesses
        !insertmacro spreadAiLog "user cancelled appRunning prompt"
        Quit
      ${else}
        !insertmacro spreadAiLog "backend-only target process detected; entering stop flow without appRunning prompt"
      ${endIf}

      spreadAiStopProcesses:
      DetailPrint "$(appClosing)"

      spreadAiStopLoop:
        IntOp $R1 $R1 + 1
        !insertmacro spreadAiLog "stop loop iteration=$R1"
        ${if} $R1 <= 1
          !insertmacro spreadAiStopInstalledProcesses 0
        ${else}
          !insertmacro spreadAiStopInstalledProcesses 1
        ${endIf}
        Sleep 1000

        !insertmacro spreadAiFindInstalledProcesses $R0 $R2
        !insertmacro spreadAiLog "after stop find result=$R0 appResult=$R2 iteration=$R1"
        ${if} $R0 != 0
          !insertmacro spreadAiLog "no matching target process remains; continue installer"
          Goto spreadAiNotRunning
        ${endIf}

        ${if} $R1 < 5
          Goto spreadAiStopLoop
        ${endIf}

        !insertmacro spreadAiLog "max retries reached; showing appCannotBeClosed"
        !insertmacro spreadAiWriteProcessSnapshot "before-appCannotBeClosed"
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY spreadAiStopLoop
        !insertmacro spreadAiLog "user cancelled appCannotBeClosed prompt"
        Quit

      spreadAiNotRunning:
    ${else}
      !insertmacro spreadAiLog "no target process detected at customCheckAppRunning"
    ${endIf}
  ${endIf}
!macroend
