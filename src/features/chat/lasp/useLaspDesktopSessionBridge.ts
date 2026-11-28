import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { useNavigate } from "react-router-dom"

import {
  completeCurrentSceneTask,
  interruptAgentInstance,
  stopScene,
  type AgentMessageSubmissionResponse,
} from "@/features/chat/api/agentRuntimeApi"
import { createScene, deleteScene, getScene, type Project, type Scene } from "@/features/chat/api/sceneApi"
import type { SceneFallbackLlm } from "@/features/chat/components/SceneSelector"
import {
  createLaspSessionController,
  LaspSessionError,
  type LaspSendMessageArgs,
} from "@/features/chat/lasp/laspSessionController"
import { getAgentRuntimeState, useChatStore } from "@/features/chat/model/chatStore"
import { useSceneUiStore } from "@/features/chat/model/sceneStore"
import { useWorkspaceUiStore } from "@/features/chat/model/workspaceStore"
import type { SceneCommunicationManager } from "@/features/chat/runtime/sceneCommunication"
import { claimScene } from "@/features/chat/sceneClaimRegistry"

type UseLaspDesktopSessionBridgeOptions = {
  currentWorkspacePath: string | null
  openWorkspaceProgrammatic: (workspacePath: string) => Promise<{ workspacePath: string; project: Project }>
  attachSceneAsync: (args: {
    sceneId: string
    workspacePath: string
    fallbackLlm: SceneFallbackLlm | null
  }) => Promise<unknown>
  sendUserMessage: (args: LaspSendMessageArgs) => Promise<AgentMessageSubmissionResponse>
  activateScene: (sceneId: string | null) => void
  closeSceneTab: (sceneId: string) => void
  sceneCommunication: SceneCommunicationManager
  onClaimSceneKey?: (claimKey: string) => void
}

const SCENE_LIST_QUERY_KEY = (projectId: string) => ["chat", "scenes", projectId] as const

export function useLaspDesktopSessionBridge(options: UseLaspDesktopSessionBridgeOptions): void {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const latestRef = useRef(options)
  latestRef.current = options
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate

  useEffect(() => {
    const bridge = typeof window === "undefined" ? undefined : window.spreadDesktop
    if (bridge?.isElectron !== true) return
    if (typeof bridge.reportWorkspaceState !== "function") return
    void bridge.reportWorkspaceState({ workspacePath: options.currentWorkspacePath ?? null }).catch(() => {})
  }, [options.currentWorkspacePath])

  useEffect(() => {
    const bridge = typeof window === "undefined" ? undefined : window.spreadDesktop
    if (bridge?.isElectron !== true) return
    if (typeof bridge.onLaspBridgeRequest !== "function" || typeof bridge.sendLaspBridgeResult !== "function") {
      return
    }

    const controller = createLaspSessionController({
      getCurrentWorkspacePath: () => useWorkspaceUiStore.getState().currentWorkspace?.path ?? null,
      getCurrentProject: () => useSceneUiStore.getState().currentProject,
      openWorkspaceProgrammatic: (workspacePath) => latestRef.current.openWorkspaceProgrammatic(workspacePath),
      getSceneSlice: (sceneId) => useChatStore.getState().scenes[sceneId],
      getPendingInteraction: (sceneId, agentInstanceId) =>
        getAgentRuntimeState(sceneId, agentInstanceId)?.pendingInteraction ?? null,
      hasSceneCommunicationReady: (sceneId) =>
        latestRef.current.sceneCommunication.hasEventClient(sceneId)
        && latestRef.current.sceneCommunication.hasHeartbeat(sceneId),
      claimScene: (workspacePath, sceneId) => {
        const key = `${workspacePath}::${sceneId}`
        claimScene(key)
        latestRef.current.onClaimSceneKey?.(key)
      },
      openSceneInStore: (sceneId, sceneName, openOptions) =>
        useChatStore.getState().openScene(sceneId, sceneName, openOptions),
      activateScene: (sceneId) => latestRef.current.activateScene(sceneId),
      navigateToChat: () => navigateRef.current("/chat"),
      closeSceneTab: (sceneId) => latestRef.current.closeSceneTab(sceneId),
      attachSceneAsync: (args) => latestRef.current.attachSceneAsync(args),
      getScene: (workspacePath, sceneId) => getScene(workspacePath, sceneId),
      createScene: (body) => createScene(body),
      deleteScene: (workspacePath, sceneId) => deleteScene(workspacePath, sceneId),
      upsertSceneListCache: (projectId, scene) => {
        queryClient.setQueryData<Scene[]>(SCENE_LIST_QUERY_KEY(projectId), (current) => {
          if (!current) return [scene]
          if (current.some((item) => item.scene_id === scene.scene_id)) return current
          return [scene, ...current]
        })
      },
      removeSceneListCache: (projectId, sceneId) => {
        queryClient.setQueryData<Scene[]>(SCENE_LIST_QUERY_KEY(projectId), (current) =>
          current ? current.filter((item) => item.scene_id !== sceneId) : current,
        )
      },
      sendUserMessage: (args) => latestRef.current.sendUserMessage(args),
      completeCurrentSceneTask: (sceneId, workspacePath) => completeCurrentSceneTask(sceneId, workspacePath),
      stopScene: (sceneId, body) => stopScene(sceneId, body),
      interruptAgentInstance: (instanceId, body) => interruptAgentInstance(instanceId, body),
    })

    const unsubscribe = bridge.onLaspBridgeRequest((request) => {
      const rpcId = request?.rpcId
      const requestType = request?.requestType
      const payload = request?.payload ?? {}
      if (!rpcId || !requestType) return

      void controller
        .executeRequest(requestType, payload)
        .then((result) => {
          bridge.sendLaspBridgeResult?.({
            rpcId,
            success: true,
            result: result as Record<string, unknown>,
          })
        })
        .catch((error: unknown) => {
          const errorCode = error instanceof LaspSessionError ? error.errorCode : "FRONTEND_COMMAND_FAILED"
          const message = error instanceof Error && error.message.trim()
            ? error.message.trim()
            : "前端执行 LASP 会话操作失败。"
          bridge.sendLaspBridgeResult?.({
            rpcId,
            success: false,
            error_code: errorCode,
            message,
          })
        })
    })

    void bridge.reportLaspSessionReady?.(true).catch(() => {})
    return () => {
      unsubscribe()
      void bridge.reportLaspSessionReady?.(false).catch(() => {})
    }
  }, [queryClient])
}
