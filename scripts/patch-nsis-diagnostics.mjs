import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const nsisRoot = path.join(projectRoot, "node_modules", "app-builder-lib", "templates", "nsis")

async function patchFile(relativePath, replacements) {
  const filePath = path.join(nsisRoot, relativePath)
  let content = await fs.readFile(filePath, "utf8")
  let changed = false

  for (const { marker, search, replace } of replacements) {
    if (content.includes(marker)) {
      continue
    }
    if (!content.includes(search)) {
      throw new Error(`Cannot patch ${relativePath}: expected source block not found for marker ${marker}`)
    }
    content = content.replace(search, replace)
    changed = true
  }

  if (changed) {
    await fs.writeFile(filePath, content, "utf8")
    console.log(`Patched electron-builder NSIS diagnostics: ${relativePath}`)
  }
}

await patchFile("include/installUtil.nsh", [
  {
    marker: "spread-ai-diagnostics: uninstallOldVersion enter",
    search: "Function uninstallOldVersion\n  Var /GLOBAL uninstallerFileName",
    replace: "Function uninstallOldVersion\n  !ifmacrodef spreadAiLog\n    !insertmacro spreadAiLog \"spread-ai-diagnostics: uninstallOldVersion enter\"\n    !insertmacro spreadAiWriteProcessSnapshot \"uninstallOldVersion-enter\"\n  !endif\n  Var /GLOBAL uninstallerFileName",
  },
  {
    marker: "spread-ai-diagnostics: uninstallOldVersion registry rootKey",
    search: "  !insertmacro readReg $uninstallString \"$rootKey\" \"${UNINSTALL_REGISTRY_KEY}\" UninstallString\n  ${if} $uninstallString == \"\"",
    replace: "  !insertmacro readReg $uninstallString \"$rootKey\" \"${UNINSTALL_REGISTRY_KEY}\" UninstallString\n  !ifmacrodef spreadAiLog\n    !insertmacro spreadAiLog \"spread-ai-diagnostics: uninstallOldVersion registry rootKey=$rootKey uninstallString=$uninstallString\"\n  !endif\n  ${if} $uninstallString == \"\"",
  },
  {
    marker: "spread-ai-diagnostics: uninstallOldVersion resolved",
    search: "  ${if} $installMode == \"CurrentUser\"",
    replace: "  !ifmacrodef spreadAiLog\n    !insertmacro spreadAiLog \"spread-ai-diagnostics: uninstallOldVersion resolved installationDir=$installationDir uninstaller=$uninstallerFileName installMode=$installMode\"\n    !insertmacro spreadAiWriteProcessSnapshot \"uninstallOldVersion-resolved\"\n  !endif\n\n  ${if} $installMode == \"CurrentUser\"",
  },
  {
    marker: "spread-ai-diagnostics: uninstallOldVersion copied",
    search: "  !insertmacro copyFile \"$uninstallerFileName\" \"$uninstallerFileNameTemp\"\n\n  # Retry counter",
    replace: "  !insertmacro copyFile \"$uninstallerFileName\" \"$uninstallerFileNameTemp\"\n  !ifmacrodef spreadAiLog\n    !insertmacro spreadAiLog \"spread-ai-diagnostics: uninstallOldVersion copied old uninstaller temp=$uninstallerFileNameTemp args=/S /KEEP_APP_DATA $0 _?=$installationDir\"\n  !endif\n\n  # Retry counter",
  },
  {
    marker: "spread-ai-diagnostics: uninstallOldVersion loop iteration",
    search: "  UninstallLoop:\n    IntOp $R5 $R5 + 1\n\n    ${if} $R5 > 5",
    replace: "  UninstallLoop:\n    IntOp $R5 $R5 + 1\n    !ifmacrodef spreadAiLog\n      !insertmacro spreadAiLog \"spread-ai-diagnostics: uninstallOldVersion loop iteration=$R5 lastResult=$R0\"\n      !insertmacro spreadAiWriteProcessSnapshot \"uninstallOldVersion-loop-$R5\"\n    !endif\n\n    ${if} $R5 > 5",
  },
  {
    marker: "spread-ai-diagnostics: uninstallOldVersion showing appCannotBeClosed",
    search: "      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \"$(appCannotBeClosed)\" /SD IDCANCEL IDRETRY OneMoreAttempt",
    replace: "      !ifmacrodef spreadAiLog\n        !insertmacro spreadAiLog \"spread-ai-diagnostics: uninstallOldVersion showing appCannotBeClosed lastResult=$R0 iteration=$R5\"\n        !insertmacro spreadAiWriteProcessSnapshot \"uninstallOldVersion-before-appCannotBeClosed\"\n      !endif\n      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \"$(appCannotBeClosed)\" /SD IDCANCEL IDRETRY OneMoreAttempt",
  },
  {
    marker: "spread-ai-diagnostics: old uninstaller ExecWait begin",
    search: "  OneMoreAttempt:\n    ExecWait '\"$uninstallerFileNameTemp\" /S /KEEP_APP_DATA $0 _?=$installationDir' $R0\n    ifErrors TryInPlace CheckResult",
    replace: "  OneMoreAttempt:\n    !ifmacrodef spreadAiLog\n      !insertmacro spreadAiLog \"spread-ai-diagnostics: old uninstaller ExecWait begin temp=$uninstallerFileNameTemp args=/S /KEEP_APP_DATA $0 _?=$installationDir\"\n    !endif\n    ExecWait '\"$uninstallerFileNameTemp\" /S /KEEP_APP_DATA $0 _?=$installationDir' $R0\n    !ifmacrodef spreadAiLog\n      !insertmacro spreadAiLog \"spread-ai-diagnostics: old uninstaller ExecWait result=$R0\"\n      !insertmacro spreadAiWriteProcessSnapshot \"old-uninstaller-after-execwait-$R0\"\n    !endif\n    ifErrors TryInPlace CheckResult",
  },
  {
    marker: "spread-ai-diagnostics: old uninstaller temp ExecWait had NSIS error",
    search: "    TryInPlace:\n      # the execution failed - might have been caused by some group policy restrictions",
    replace: "    TryInPlace:\n      !ifmacrodef spreadAiLog\n        !insertmacro spreadAiLog \"spread-ai-diagnostics: old uninstaller temp ExecWait had NSIS error; trying in-place uninstaller=$uninstallerFileName\"\n      !endif\n      # the execution failed - might have been caused by some group policy restrictions",
  },
  {
    marker: "spread-ai-diagnostics: in-place uninstaller ExecWait result",
    search: "      ExecWait '\"$uninstallerFileName\" /S /KEEP_APP_DATA $0 _?=$installationDir' $R0\n      ifErrors DoesNotExist",
    replace: "      ExecWait '\"$uninstallerFileName\" /S /KEEP_APP_DATA $0 _?=$installationDir' $R0\n      !ifmacrodef spreadAiLog\n        !insertmacro spreadAiLog \"spread-ai-diagnostics: in-place uninstaller ExecWait result=$R0\"\n        !insertmacro spreadAiWriteProcessSnapshot \"in-place-uninstaller-after-execwait-$R0\"\n      !endif\n      ifErrors DoesNotExist",
  },
])

await patchFile("include/extractAppPackage.nsh", [
  {
    marker: "spread-ai-diagnostics: extractUsing7za begin",
    search: "!macro extractUsing7za FILE\n  Push $OUTDIR",
    replace: "!macro extractUsing7za FILE\n  !ifmacrodef spreadAiLog\n    !insertmacro spreadAiLog \"spread-ai-diagnostics: extractUsing7za begin file=${FILE} outDir=$OUTDIR instDir=$INSTDIR\"\n    !insertmacro spreadAiWriteProcessSnapshot \"extractUsing7za-begin\"\n  !endif\n  Push $OUTDIR",
  },
  {
    marker: "spread-ai-diagnostics: extractUsing7za copy loop",
    search: "  LoopExtract7za:\n    IntOp $R1 $R1 + 1\n\n    # Attempt to copy files in atomic way",
    replace: "  LoopExtract7za:\n    IntOp $R1 $R1 + 1\n    !ifmacrodef spreadAiLog\n      !insertmacro spreadAiLog \"spread-ai-diagnostics: extractUsing7za copy loop iteration=$R1 outDir=$OUTDIR instDir=$INSTDIR\"\n    !endif\n\n    # Attempt to copy files in atomic way",
  },
  {
    marker: "spread-ai-diagnostics: extractUsing7za CopyFiles failed",
    search: "    DetailPrint `Can't modify \"${PRODUCT_NAME}\"'s files.`\n    ${if} $R1 < 5",
    replace: "    DetailPrint `Can't modify \"${PRODUCT_NAME}\"'s files.`\n    !ifmacrodef spreadAiLog\n      !insertmacro spreadAiLog \"spread-ai-diagnostics: extractUsing7za CopyFiles failed iteration=$R1 outDir=$OUTDIR instDir=$INSTDIR\"\n      !insertmacro spreadAiWriteProcessSnapshot \"extractUsing7za-copy-failed-$R1\"\n    !endif\n    ${if} $R1 < 5",
  },
  {
    marker: "spreadAiWriteExtractFailureDetails \"extractUsing7za-copy-failed-$R1\"",
    search: "      !insertmacro spreadAiLog \"spread-ai-diagnostics: extractUsing7za CopyFiles failed iteration=$R1 outDir=$OUTDIR instDir=$INSTDIR\"\n      !insertmacro spreadAiWriteProcessSnapshot \"extractUsing7za-copy-failed-$R1\"",
    replace: "      !insertmacro spreadAiLog \"spread-ai-diagnostics: extractUsing7za CopyFiles failed iteration=$R1 outDir=$OUTDIR instDir=$INSTDIR\"\n      !ifmacrodef spreadAiWriteExtractFailureDetails\n        !insertmacro spreadAiWriteExtractFailureDetails \"extractUsing7za-copy-failed-$R1\"\n      !endif\n      !insertmacro spreadAiWriteProcessSnapshot \"extractUsing7za-copy-failed-$R1\"",
  },
  {
    marker: "spread-ai-diagnostics: extractUsing7za auto fallback after CopyFiles failures",
    search: "      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \"$(appCannotBeClosed)\" /SD IDRETRY IDCANCEL AbortExtract7za",
    replace: "      !ifmacrodef spreadAiLog\n        !insertmacro spreadAiLog \"spread-ai-diagnostics: extractUsing7za auto fallback after CopyFiles failures iteration=$R1\"\n        !insertmacro spreadAiWriteProcessSnapshot \"extractUsing7za-before-auto-fallback\"\n      !endif\n      Goto FallbackExtract7za",
  },
  {
    marker: "FallbackExtract7za:",
    search: "    # As an absolutely last resort after a few automatic attempts and user\n    # intervention - we will just overwrite everything with `Nsis7z::Extract`",
    replace: "  FallbackExtract7za:\n    # As an automatic fallback after repeated CopyFiles failures, overwrite everything with `Nsis7z::Extract`\n    # even though it is not atomic and will ignore errors.",
  },
  {
    marker: "spread-ai-diagnostics: extractUsing7za removed unused AbortExtract7za label",
    search: "  AbortExtract7za:\n    Quit\n\n  RetryExtract7za:",
    replace: "  # spread-ai-diagnostics: extractUsing7za removed unused AbortExtract7za label\n\n  RetryExtract7za:",
  },
  {
    marker: "spread-ai-diagnostics: extractUsing7za done",
    search: "  DoneExtract7za:\n!macroend",
    replace: "  DoneExtract7za:\n  !ifmacrodef spreadAiLog\n    !insertmacro spreadAiLog \"spread-ai-diagnostics: extractUsing7za done iteration=$R1\"\n    !insertmacro spreadAiWriteProcessSnapshot \"extractUsing7za-done\"\n  !endif\n!macroend",
  },
])

await patchFile("include/allowOnlyOneInstallerInstance.nsh", [
  {
    marker: "spread-ai-diagnostics: default _CHECK_APP_RUNNING enter",
    search: "!macro _CHECK_APP_RUNNING\n  ${GetProcessInfo} 0 $pid $1 $2 $3 $4",
    replace: "!macro _CHECK_APP_RUNNING\n  !ifmacrodef spreadAiLog\n    !insertmacro spreadAiLog \"spread-ai-diagnostics: default _CHECK_APP_RUNNING enter instDir=$INSTDIR app=${APP_EXECUTABLE_FILENAME}\"\n    !insertmacro spreadAiWriteProcessSnapshot \"default-check-enter\"\n  !endif\n  ${GetProcessInfo} 0 $pid $1 $2 $3 $4",
  },
  {
    marker: "spread-ai-diagnostics: default _CHECK_APP_RUNNING find result",
    search: "    !insertmacro FIND_PROCESS \"${APP_EXECUTABLE_FILENAME}\" $R0\n    ${if} $R0 == 0",
    replace: "    !insertmacro FIND_PROCESS \"${APP_EXECUTABLE_FILENAME}\" $R0\n    !ifmacrodef spreadAiLog\n      !insertmacro spreadAiLog \"spread-ai-diagnostics: default _CHECK_APP_RUNNING find result=$R0 currentExe=$3\"\n    !endif\n    ${if} $R0 == 0",
  },
  {
    marker: "spread-ai-diagnostics: default _CHECK_APP_RUNNING showing appRunning",
    search: "      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION \"$(appRunning)\" /SD IDOK IDOK doStopProcess",
    replace: "      !ifmacrodef spreadAiLog\n        !insertmacro spreadAiLog \"spread-ai-diagnostics: default _CHECK_APP_RUNNING showing appRunning\"\n      !endif\n      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION \"$(appRunning)\" /SD IDOK IDOK doStopProcess",
  },
  {
    marker: "spread-ai-diagnostics: default _CHECK_APP_RUNNING loop iteration",
    search: "      loop:\n        IntOp $R1 $R1 + 1\n\n        !insertmacro FIND_PROCESS \"${APP_EXECUTABLE_FILENAME}\" $R0",
    replace: "      loop:\n        IntOp $R1 $R1 + 1\n        !ifmacrodef spreadAiLog\n          !insertmacro spreadAiLog \"spread-ai-diagnostics: default _CHECK_APP_RUNNING loop iteration=$R1\"\n          !insertmacro spreadAiWriteProcessSnapshot \"default-check-loop-$R1\"\n        !endif\n\n        !insertmacro FIND_PROCESS \"${APP_EXECUTABLE_FILENAME}\" $R0",
  },
  {
    marker: "spread-ai-diagnostics: default _CHECK_APP_RUNNING showing appCannotBeClosed",
    search: "          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \"$(appCannotBeClosed)\" /SD IDCANCEL IDRETRY loop",
    replace: "          !ifmacrodef spreadAiLog\n            !insertmacro spreadAiLog \"spread-ai-diagnostics: default _CHECK_APP_RUNNING showing appCannotBeClosed iteration=$R1 findResult=$R0\"\n            !insertmacro spreadAiWriteProcessSnapshot \"default-check-before-appCannotBeClosed\"\n          !endif\n          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \"$(appCannotBeClosed)\" /SD IDCANCEL IDRETRY loop",
  },
])
