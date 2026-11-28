import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import { listRecentWorkspaces, openOrCreateProject } from "@/features/chat/api/sceneApi"
import { loadWorkspaceTree, type WorkspaceTreeResponse } from "@/features/chat/api/workspacesApi"
import type { WorkspaceTreeStatus } from "@/features/chat/components/WorkspaceTree"
import { useSceneUiStore } from "@/features/chat/model/sceneStore"
import { useWorkspaceUiStore } from "@/features/chat/model/workspaceStore"
import { mergeWorkspaceDirectoryChildren, type WorkspaceNode } from "@/features/chat/model/workspaceTree"
import { readMemoryDraftGuardSnapshot } from "@/features/memory/memoryDraftGuard"
import { HttpError } from "@/shared/api/httpClient"
import { useAppConfirm, useAppNotification } from "@/shared/interaction/AppInteractionProvider"

const WORKSPACE_TREE_INITIAL_MAX_DEPTH = 2
const WORKSPACE_TREE_LAZY_MAX_DEPTH = 2
const WORKSPACE_TREE_MAX_ENTRIES_PER_DIRECTORY = 80

type ChatWorkspaceControllerOptions = {
  currentWorkspacePath: string | null
  isMobileLayout: boolean
  /** 打开新工作区成功后，由 ChatPage 清理旧 Scene 的通信、presence、outbox 与本地场景。 */
  onBeforeWorkspaceOpen: () => void
}

export function useChatWorkspaceController({
  currentWorkspacePath,
  isMobileLayout,
  onBeforeWorkspaceOpen,
}: ChatWorkspaceControllerOptions) {
  const confirm = useAppConfirm()
  const { notify } = useAppNotification()
  const currentWorkspace = useWorkspaceUiStore((state) => state.currentWorkspace)
  const selectedPath = useWorkspaceUiStore((state) => state.selectedPath)
  const setCurrentWorkspace = useWorkspaceUiStore((state) => state.setCurrentWorkspace)
  const setSelectedPath = useWorkspaceUiStore((state) => state.setSelectedPath)
  const currentProject = useSceneUiStore((state) => state.currentProject)
  const setCurrentProject = useSceneUiStore((state) => state.setCurrentProject)
  const resetProject = useSceneUiStore((state) => state.resetProject)
  const [workspacePathInput, setWorkspacePathInput] = useState(currentWorkspace?.path ?? "")
  const [workspace, setWorkspace] = useState<WorkspaceTreeResponse | null>(null)
  const [loadingDirectoryPaths, setLoadingDirectoryPaths] = useState<Set<string>>(() => new Set())
  const [directoryLoadErrors, setDirectoryLoadErrors] = useState<Record<string, string | undefined>>({})
  const autoLoadedWorkspacePathRef = useRef<string | null>(null)
  const workspaceSwitchConfirmationPathRef = useRef<string | null>(null)
  const workspaceOpenInFlightPathRef = useRef<string | null>(null)
  const workspaceSystemOpenInFlightPathRef = useRef<string | null>(null)
  const workspaceRevealPromptPathRef = useRef<string | null>(null)
  const desktopBridge = typeof window === "undefined" ? undefined : window.spreadDesktop
  const canOpenWorkspacePathWithSystem = !isMobileLayout
    && desktopBridge?.isElectron === true
    && typeof desktopBridge.openSystemPath === "function"

  const recentWorkspacesQuery = useQuery({
    queryKey: ["chat", "recent-workspaces"],
    queryFn: listRecentWorkspaces,
    enabled: !workspace,
    retry: shouldRetryRecentWorkspacesQuery,
    retryDelay: 1000,
  })

  const workspaceMutation = useMutation({
    mutationFn: ({ directoryPath }: { directoryPath: string; mode: "open" | "refresh" }) =>
      loadWorkspaceTree({
        directory_path: directoryPath,
        max_depth: WORKSPACE_TREE_INITIAL_MAX_DEPTH,
        max_entries_per_directory: WORKSPACE_TREE_MAX_ENTRIES_PER_DIRECTORY,
      }),
    onSuccess: (data, variables) => {
      if (variables.mode === "open") onBeforeWorkspaceOpen()
      setWorkspace(data)
      setLoadingDirectoryPaths(new Set())
      setDirectoryLoadErrors({})
      setWorkspacePathInput(data.path)
      setCurrentWorkspace({ name: data.name, path: data.path })
      if (variables.mode === "open") resetProject()
    },
    onSettled: (_data, _error, variables) => {
      if (variables.mode === "open" && workspaceOpenInFlightPathRef.current === variables.directoryPath) {
        workspaceOpenInFlightPathRef.current = null
      }
    },
  })

  const workspaceDirectoryMutation = useMutation({
    mutationFn: ({ directoryPath }: { directoryPath: string }) =>
      loadWorkspaceTree({
        directory_path: directoryPath,
        max_depth: WORKSPACE_TREE_LAZY_MAX_DEPTH,
        max_entries_per_directory: WORKSPACE_TREE_MAX_ENTRIES_PER_DIRECTORY,
      }),
    onMutate: (variables) => {
      setLoadingDirectoryPaths((current) => new Set(current).add(variables.directoryPath))
      setDirectoryLoadErrors((current) => {
        if (!current[variables.directoryPath]) return current
        const next = { ...current }
        delete next[variables.directoryPath]
        return next
      })
    },
    onSuccess: (data, variables) => {
      setWorkspace((current) => current
        ? mergeWorkspaceDirectoryChildren(current, variables.directoryPath, data.children)
        : current)
    },
    onError: (error, variables) => {
      const message = error instanceof Error ? error.message : "目录加载失败。"
      setDirectoryLoadErrors((current) => ({ ...current, [variables.directoryPath]: message }))
    },
    onSettled: (_data, _error, variables) => {
      setLoadingDirectoryPaths((current) => {
        const next = new Set(current)
        next.delete(variables.directoryPath)
        return next
      })
    },
  })

  const suppressAutoProjectPathRef = useRef<string | null>(null)

  const projectMutation = useMutation({
    mutationFn: (workspaceArgs: { workspace_path: string; name: string }) =>
      openOrCreateProject({ workspace_path: workspaceArgs.workspace_path, name: workspaceArgs.name }),
    onSuccess: (project, variables) => setCurrentProject(project, variables.workspace_path),
  })

  // workspace 加载成功后自动 open-or-create-project，保证后端 scene_id 透传链路可用。
  useEffect(() => {
    if (!workspace) return
    if (currentWorkspacePath === workspace.path) return
    const suppressed = suppressAutoProjectPathRef.current
    if (suppressed && suppressed.replace(/[\\/]+$/, "").toLowerCase() === workspace.path.replace(/[\\/]+$/, "").toLowerCase()) return
    if (projectMutation.isPending) return
    projectMutation.mutate({ workspace_path: workspace.path, name: workspace.name })
  }, [workspace, currentWorkspacePath])

  const openWorkspace = async (directoryPath: string) => {
    const path = directoryPath.trim()
    if (!path || workspaceMutation.isPending || workspaceOpenInFlightPathRef.current !== null) return
    const sourceWorkspacePath = currentWorkspacePath
    if (path !== sourceWorkspacePath) {
      const desktopBridge = typeof window === "undefined" ? undefined : window.spreadDesktop
      if (desktopBridge?.isElectron === true && typeof desktopBridge.claimProjectWorkspace === "function") {
        try {
          const claim = await desktopBridge.claimProjectWorkspace(path)
          if (claim?.focusedExisting) return
        } catch {
        }
      }
    }
    if (path !== sourceWorkspacePath) {
      if (workspaceSwitchConfirmationPathRef.current !== null) return
      const guard = readMemoryDraftGuardSnapshot()
      if (guard.dirty) {
        workspaceSwitchConfirmationPathRef.current = path
        try {
          const confirmed = await confirm({
            title: "切换项目工作区",
            description: guard.confirmLeaveMessage,
            confirmLabel: "放弃修改并切换",
            cancelLabel: "留在当前项目",
            tone: "warning",
          })
          if (!confirmed) return
        } finally {
          if (workspaceSwitchConfirmationPathRef.current === path) {
            workspaceSwitchConfirmationPathRef.current = null
          }
        }
      }
      const latestWorkspacePath = useSceneUiStore.getState().currentWorkspacePath
      if (latestWorkspacePath === path) return
      if (latestWorkspacePath !== sourceWorkspacePath) {
        notify({
          title: "未切换项目工作区",
          message: "确认期间当前项目已经变化，请重新选择目标工作区。",
          tone: "warning",
        })
        return
      }
    }
    if (workspaceMutation.isPending || workspaceOpenInFlightPathRef.current !== null) return
    autoLoadedWorkspacePathRef.current = path
    workspaceOpenInFlightPathRef.current = path
    workspaceMutation.mutate({ directoryPath: path, mode: "open" })
  }

  const openWorkspaceProgrammatic = async (directoryPath: string) => {
    const path = directoryPath.trim()
    if (!path) throw new Error("workspace_path 不能为空。")
    if (workspaceMutation.isPending || workspaceOpenInFlightPathRef.current !== null) {
      throw new Error("当前窗口正在切换项目工作区，请稍后重试。")
    }
    autoLoadedWorkspacePathRef.current = path
    workspaceOpenInFlightPathRef.current = path
    suppressAutoProjectPathRef.current = path
    try {
      const tree = await workspaceMutation.mutateAsync({ directoryPath: path, mode: "open" })
      autoLoadedWorkspacePathRef.current = tree.path
      suppressAutoProjectPathRef.current = tree.path
      const project = await projectMutation.mutateAsync({ workspace_path: tree.path, name: tree.name })
      return { workspacePath: tree.path, project }
    } finally {
      if (suppressAutoProjectPathRef.current === path || suppressAutoProjectPathRef.current === useWorkspaceUiStore.getState().currentWorkspace?.path) {
        suppressAutoProjectPathRef.current = null
      }
    }
  }

  const refreshWorkspaceTree = (directoryPath: string | null | undefined) => {
    const path = directoryPath?.trim()
    if (!path) return
    workspaceMutation.mutate({ directoryPath: path, mode: "refresh" })
  }

  const loadWorkspaceDirectory = (node: WorkspaceNode) => {
    if (node.type !== "folder" || node.children_loaded !== false) return
    const path = node.path.trim()
    if (!path || loadingDirectoryPaths.has(path)) return
    workspaceDirectoryMutation.mutate({ directoryPath: path })
  }

  const openWorkspaceNodeWithSystem = async (node: WorkspaceNode) => {
    const bridge = typeof window === "undefined" ? undefined : window.spreadDesktop
    if (bridge?.isElectron !== true || typeof bridge.openSystemPath !== "function") return
    const targetPath = node.path
    if (!targetPath || workspaceSystemOpenInFlightPathRef.current !== null) return
    const workspacePathAtRequest = useWorkspaceUiStore.getState().currentWorkspace?.path ?? null
    workspaceSystemOpenInFlightPathRef.current = targetPath
    let openResult: SpreadDesktopPathOperationResult
    try {
      openResult = await bridge.openSystemPath(targetPath)
    } catch (error) {
      openResult = {
        ok: false,
        error: desktopPathOperationErrorMessage(error, "调用操作系统打开路径时发生错误。"),
      }
    } finally {
      if (workspaceSystemOpenInFlightPathRef.current === targetPath) {
        workspaceSystemOpenInFlightPathRef.current = null
      }
    }
    if (openResult?.ok === true) return
    const openError = desktopPathOperationErrorMessage(openResult?.error, "操作系统未能打开该路径。")
    if (typeof bridge.revealSystemPath !== "function" || workspaceRevealPromptPathRef.current !== null) {
      notify({
        title: `无法使用系统打开 ${node.name}`,
        message: `${targetPath}\n${openError}`,
        tone: "error",
      })
      return
    }

    workspaceRevealPromptPathRef.current = targetPath
    let shouldReveal = false
    try {
      shouldReveal = await confirm({
        title: `无法使用系统打开 ${node.name}`,
        description: `${targetPath}\n\n${openError}\n\n是否改为在系统文件管理器中显示该路径？`,
        confirmLabel: "在文件管理器中显示",
        cancelLabel: "关闭",
        tone: "warning",
      })
    } finally {
      if (workspaceRevealPromptPathRef.current === targetPath) {
        workspaceRevealPromptPathRef.current = null
      }
    }
    if (!shouldReveal) return

    const latestWorkspacePath = useWorkspaceUiStore.getState().currentWorkspace?.path ?? null
    if (latestWorkspacePath !== workspacePathAtRequest) {
      notify({
        title: "未在文件管理器中显示",
        message: "确认期间当前项目工作区已经变化，请在新的工作区中重新操作。",
        tone: "warning",
      })
      return
    }
    const latestBridge = typeof window === "undefined" ? undefined : window.spreadDesktop
    if (latestBridge?.isElectron !== true || typeof latestBridge.revealSystemPath !== "function") {
      notify({
        title: "无法在文件管理器中显示",
        message: "桌面系统能力当前不可用。",
        tone: "error",
      })
      return
    }
    let revealResult: SpreadDesktopPathOperationResult
    try {
      revealResult = await latestBridge.revealSystemPath(targetPath)
    } catch (error) {
      revealResult = {
        ok: false,
        error: desktopPathOperationErrorMessage(error, "调用系统文件管理器时发生错误。"),
      }
    }
    if (revealResult?.ok !== true) {
      notify({
        title: "无法在文件管理器中显示",
        message: `${targetPath}\n${desktopPathOperationErrorMessage(revealResult?.error, "操作系统未能定位该路径。")}`,
        tone: "error",
      })
    }
  }

  const workspaceTreeStatus: WorkspaceTreeStatus = workspace
    ? "ready"
    : workspaceMutation.isPending
      ? "loading"
      : workspaceMutation.isError
        ? "error"
        : "empty"

  useEffect(() => {
    if (!currentWorkspace?.path) return
    setWorkspacePathInput(currentWorkspace.path)
    if (workspace?.path === currentWorkspace.path) return
    if (autoLoadedWorkspacePathRef.current === currentWorkspace.path) return
    void openWorkspace(currentWorkspace.path)
  }, [currentWorkspace?.path, currentWorkspacePath, workspace?.path])

  return {
    canOpenWorkspacePathWithSystem,
    currentProject,
    currentWorkspace,
    directoryLoadErrors,
    loadingDirectoryPaths,
    loadWorkspaceDirectory,
    openWorkspace,
    openWorkspaceProgrammatic,
    openWorkspaceNodeWithSystem,
    projectMutation,
    recentWorkspacesQuery,
    refreshWorkspaceTree,
    selectedPath,
    setSelectedPath,
    setWorkspacePathInput,
    workspace,
    workspaceMutation,
    workspacePathInput,
    workspaceTreeStatus,
  }
}

function shouldRetryRecentWorkspacesQuery(failureCount: number, error: unknown): boolean {
  return failureCount < 30 && isBackendStartupConnectionError(error)
}

function isBackendStartupConnectionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const message = error.message.toLocaleLowerCase()
  const hasConnectionRefused = message.includes("err_connection_refused") || message.includes("econnrefused")
  if (error instanceof HttpError) {
    return error.status === 502 && hasConnectionRefused
  }
  return hasConnectionRefused
}

function desktopPathOperationErrorMessage(error: unknown, fallbackMessage: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  if (typeof error === "string" && error.trim()) return error.trim()
  return fallbackMessage
}
