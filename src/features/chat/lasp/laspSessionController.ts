import type {
  AgentInterruptResponse,
  AgentMessageSubmissionResponse,
  CompleteCurrentSceneTaskResponse,
  DetachSceneResponse,
} from "@/features/chat/api/agentRuntimeApi"
import type { UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import type { CreateSceneBody, Project, Scene } from "@/features/chat/api/sceneApi"
import type { SceneFallbackLlm } from "@/features/chat/components/SceneSelector"
import type { InteractionSelection, PendingInteraction } from "@/features/chat/model/chatTypes"
import type { SceneSlice } from "@/features/chat/model/chatStore"
import { HttpError } from "@/shared/api/httpClient"

export class LaspSessionError extends Error {
  readonly errorCode: string

  constructor(errorCode: string, message: string) {
    super(message)
    this.name = "LaspSessionError"
    this.errorCode = errorCode
  }
}

export function normalizeWorkspaceComparisonKey(rawPath: string | null | undefined): string | null {
  if (typeof rawPath !== "string") return null
  const trimmed = rawPath.trim()
  if (!trimmed) return null
  const unified = trimmed.replace(/\\/g, "/")
  const isUnc = unified.startsWith("//")
  let normalized = unified.replace(/\/+/g, "/")
  if (isUnc) normalized = `/${normalized}`
  while (normalized.length > 1 && normalized.endsWith("/")) {
    if (/^[a-zA-Z]:\/$/.test(normalized)) break
    normalized = normalized.slice(0, -1)
  }
  return /^[a-zA-Z]:/.test(normalized) ? normalized.toLowerCase() : normalized
}

export type LaspSendMessageArgs = {
  sceneId: string
  instanceId: string
  streamId: string | null
  message: string
  attachments: UserMessageAttachment[]
  clientMessageId: string
  interactionSelection?: InteractionSelection
  messageMetadata?: Record<string, unknown>
}

export type LaspSessionControllerDeps = {
  getCurrentWorkspacePath: () => string | null
  getCurrentProject: () => Project | null
  openWorkspaceProgrammatic: (workspacePath: string) => Promise<{ workspacePath: string; project: Project }>
  getSceneSlice: (sceneId: string) => SceneSlice | undefined
  getPendingInteraction: (sceneId: string, agentInstanceId: string) => PendingInteraction | null
  hasSceneCommunicationReady: (sceneId: string) => boolean
  claimScene: (workspacePath: string, sceneId: string) => void
  openSceneInStore: (sceneId: string, sceneName: string, options?: { activate?: boolean; boundAgentDefinitionId?: string }) => void
  activateScene: (sceneId: string | null) => void
  navigateToChat: () => void
  closeSceneTab: (sceneId: string) => void
  attachSceneAsync: (args: {
    sceneId: string
    workspacePath: string
    fallbackLlm: SceneFallbackLlm | null
  }) => Promise<unknown>
  getScene: (workspacePath: string, sceneId: string) => Promise<Scene>
  createScene: (body: CreateSceneBody) => Promise<Scene>
  deleteScene: (workspacePath: string, sceneId: string) => Promise<void>
  upsertSceneListCache: (projectId: string, scene: Scene) => void
  removeSceneListCache: (projectId: string, sceneId: string) => void
  sendUserMessage: (args: LaspSendMessageArgs) => Promise<AgentMessageSubmissionResponse>
  completeCurrentSceneTask: (sceneId: string, workspacePath: string) => Promise<CompleteCurrentSceneTaskResponse>
  stopScene: (sceneId: string, body: { workspace_path: string }) => Promise<DetachSceneResponse>
  interruptAgentInstance: (instanceId: string, body: { reason?: string }) => Promise<AgentInterruptResponse>
  sleep?: (ms: number) => Promise<void>
  nowMs?: () => number
}

const FORCE_ABORT_RETRY_DELAYS_MS = [150, 300, 500, 800, 1200]

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function asHttpStatus(error: unknown): number | null {
  if (error instanceof HttpError) return error.status
  if (typeof error === "object" && error !== null && "status" in error && typeof (error as { status: unknown }).status === "number") {
    return (error as { status: number }).status
  }
  return null
}

function errorMessageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  if (typeof error === "string" && error.trim()) return error.trim()
  return fallback
}

function asNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new LaspSessionError("INVALID_PAYLOAD", `缺少必填字段 ${fieldName}。`)
  }
  return value.trim()
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function parseAttachments(raw: unknown): UserMessageAttachment[] {
  if (!Array.isArray(raw)) return []
  const items: UserMessageAttachment[] = []
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue
    const rec = entry as Record<string, unknown>
    const resourceId = typeof rec.resourceId === "string" ? rec.resourceId.trim() : ""
    const kind = rec.kind === "pdf" ? "pdf" : rec.kind === "image" ? "image" : null
    if (!resourceId || !kind) continue
    items.push({
      kind,
      resourceId,
      name: typeof rec.name === "string" ? rec.name : null,
      mimeType: typeof rec.mimeType === "string" ? rec.mimeType : null,
      sizeInBytes: typeof rec.sizeInBytes === "number" ? rec.sizeInBytes : null,
      width: typeof rec.width === "number" ? rec.width : null,
      height: typeof rec.height === "number" ? rec.height : null,
      pageCount: typeof rec.pageCount === "number" ? rec.pageCount : null,
    })
  }
  return items
}

export function createLaspSessionController(deps: LaspSessionControllerDeps) {
  const sleep = deps.sleep ?? defaultSleep
  const nowMs = deps.nowMs ?? (() => Date.now())
  const locks = new Map<string, Promise<void>>()

  function resolveDeadlineMs(payload: Record<string, unknown>): number | null {
    const raw = payload.timeout_ms
    if (typeof raw !== "number" || !Number.isFinite(raw)) return null
    return nowMs() + Math.max(0, raw)
  }

  function assertWithinDeadline(deadlineMs: number | null, phase = "渲染进程命令准备"): number | null {
    if (deadlineMs === null) return null
    const rem = deadlineMs - nowMs()
    if (rem <= 0) {
      throw new LaspSessionError("FRONTEND_TIMEOUT", `${phase}已超过共享截止时间，已拒绝启动。`)
    }
    return rem
  }

  async function withLock<T>(lockKey: string, fn: () => Promise<T>, deadlineMs: number | null = null): Promise<T> {
    assertWithinDeadline(deadlineMs)
    const prev = locks.get(lockKey) ?? Promise.resolve()
    let release!: () => void
    const current = new Promise<void>((resolve) => {
      release = resolve
    })
    const chained = prev.catch(() => {}).then(() => current)
    locks.set(lockKey, chained)
    await prev.catch(() => {})
    try {
      assertWithinDeadline(deadlineMs, "等待渲染进程会话锁")
      return await fn()
    } finally {
      release()
      if (locks.get(lockKey) === chained) {
        locks.delete(lockKey)
      }
    }
  }

  async function ensureWorkspaceReady(
    requestedWorkspacePath: string,
    deadlineMs: number | null = null,
  ): Promise<{ workspacePath: string; project: Project }> {
    assertWithinDeadline(deadlineMs)
    const requestedKey = normalizeWorkspaceComparisonKey(requestedWorkspacePath)
    if (!requestedKey) {
      throw new LaspSessionError("WORKSPACE_NOT_FOUND", "workspace_path 不能为空。")
    }
    const currentPath = deps.getCurrentWorkspacePath()
    const currentProject = deps.getCurrentProject()
    const currentKey = normalizeWorkspaceComparisonKey(currentPath)
    if (currentKey === requestedKey && currentPath && currentProject) {
      return { workspacePath: currentPath, project: currentProject }
    }
    // 已有其他项目在当前窗口打开时，只有空白窗口或匹配窗口才能装载目标项目，绝不误覆盖他人项目窗口
    if (currentKey && currentKey !== requestedKey) {
      throw new LaspSessionError(
        "WORKSPACE_MISMATCH",
        `当前窗口工作区 (${currentPath}) 与目标工作区 (${requestedWorkspacePath}) 不匹配。`,
      )
    }

    const opened = await withLock(`ws:${requestedKey}`, async () => {
      const latestPath = deps.getCurrentWorkspacePath()
      const latestProject = deps.getCurrentProject()
      if (normalizeWorkspaceComparisonKey(latestPath) === requestedKey && latestPath && latestProject) {
        return { workspacePath: latestPath, project: latestProject }
      }
      return await deps.openWorkspaceProgrammatic(requestedWorkspacePath)
    }, deadlineMs)

    const verifiedKey = normalizeWorkspaceComparisonKey(deps.getCurrentWorkspacePath())
    const verifiedProject = deps.getCurrentProject()
    if (verifiedKey !== requestedKey || !verifiedProject) {
      throw new LaspSessionError(
        "FRONTEND_COMMAND_FAILED",
        `前端打开项目 ${requestedWorkspacePath} 后状态校验未就绪。`,
      )
    }
    return { workspacePath: opened.workspacePath, project: verifiedProject }
  }

  async function ensureSceneAttached(args: {
    sceneId: string
    workspacePath: string
    llmPolicyGroupId: string | null
    activateTab: boolean
    sceneNameHint?: string
  }): Promise<SceneSlice> {
    const existing = deps.getSceneSlice(args.sceneId)
    if (existing?.agentInstance && deps.hasSceneCommunicationReady(args.sceneId)) {
      if (args.activateTab) {
        deps.activateScene(args.sceneId)
      }
      return existing
    }

    let sceneRecord: Scene
    try {
      sceneRecord = await deps.getScene(args.workspacePath, args.sceneId)
    } catch (error) {
      if (asHttpStatus(error) === 404) {
        throw new LaspSessionError("INSTANCE_NOT_FOUND", `目标 Scene 不存在或无权限: ${args.sceneId}`)
      }
      throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "读取 Scene 信息失败。"))
    }
    if (sceneRecord.status === "archived") {
      throw new LaspSessionError("INSTANCE_NOT_FOUND", `目标 Scene 已归档: ${args.sceneId}`)
    }

    deps.claimScene(args.workspacePath, args.sceneId)
    deps.openSceneInStore(args.sceneId, sceneRecord.name || args.sceneNameHint || args.sceneId, {
      activate: args.activateTab,
      boundAgentDefinitionId: sceneRecord.bound_agent_definition_id,
    })

    const fallbackLlm: SceneFallbackLlm | null = args.llmPolicyGroupId
      ? { llm_policy_group_id: args.llmPolicyGroupId }
      : null
    try {
      await deps.attachSceneAsync({
        sceneId: args.sceneId,
        workspacePath: args.workspacePath,
        fallbackLlm,
      })
    } catch (error) {
      if (!existing) {
        deps.closeSceneTab(args.sceneId)
      }
      throw new LaspSessionError(
        "FRONTEND_COMMAND_FAILED",
        errorMessageOf(error, `Scene ${args.sceneId} 前端附着通信流失败。`),
      )
    }

    const hydrated = deps.getSceneSlice(args.sceneId)
    if (!hydrated?.agentInstance) {
      if (!existing) {
        deps.closeSceneTab(args.sceneId)
      }
      throw new LaspSessionError(
        "FRONTEND_COMMAND_FAILED",
        `Scene ${args.sceneId} 附着完成后仍缺少 root agent 实例状态。`,
      )
    }
    if (args.activateTab) {
      deps.activateScene(args.sceneId)
    }
    return hydrated
  }

  async function ensureWorkspace(payload: Record<string, unknown>, deadlineMs: number | null = resolveDeadlineMs(payload)) {
    const workspacePath = asNonEmptyString(payload.workspacePath ?? payload.workspace_path, "workspacePath")
    const { workspacePath: openedPath, project } = await ensureWorkspaceReady(workspacePath, deadlineMs)
    return {
      workspace_path: openedPath,
      project_id: project.project_id,
    }
  }

  async function createSession(payload: Record<string, unknown>, deadlineMs: number | null = resolveDeadlineMs(payload)) {
    const workspacePath = asNonEmptyString(payload.workspace_path, "workspace_path")
    const agentDefinitionId = asNonEmptyString(payload.agent_definition_id, "agent_definition_id")
    const agentName = typeof payload.agent_name === "string" && payload.agent_name.trim()
      ? payload.agent_name.trim()
      : agentDefinitionId
    const sceneName = typeof payload.scene_name === "string" && payload.scene_name.trim()
      ? payload.scene_name.trim()
      : `LASP · ${agentName}`
    const llmPolicyGroupId = typeof payload.llm_policy_group_id === "string" && payload.llm_policy_group_id.trim()
      ? payload.llm_policy_group_id.trim()
      : null

    const { workspacePath: canonicalWs, project } = await ensureWorkspaceReady(workspacePath, deadlineMs)
    assertWithinDeadline(deadlineMs, "创建受管会话")
    const createdScene = await deps.createScene({
      workspace_path: canonicalWs,
      project_id: project.project_id,
      name: sceneName,
      bound_agent_definition_id: agentDefinitionId,
      description: "Managed via LASP Hub",
      metadata: { lasp_managed: true },
    })

    try {
      const attached = await withLock(`scene:${createdScene.scene_id}`, () =>
        ensureSceneAttached({
          sceneId: createdScene.scene_id,
          workspacePath: canonicalWs,
          llmPolicyGroupId,
          activateTab: true,
          sceneNameHint: createdScene.name,
        }),
      deadlineMs)
      deps.upsertSceneListCache(project.project_id, createdScene)
      deps.navigateToChat()
      const rootInstance = attached.agentInstance!
      return {
        scene_id: createdScene.scene_id,
        project_id: project.project_id,
        workspace_path: canonicalWs,
        root_agent_instance_id: rootInstance.instance_id,
        communication_stream_id: attached.streamId,
        status: rootInstance.status,
      }
    } catch (error) {
      deps.closeSceneTab(createdScene.scene_id)
      try {
        await deps.deleteScene(canonicalWs, createdScene.scene_id)
      } catch {
      }
      deps.removeSceneListCache(project.project_id, createdScene.scene_id)
      if (error instanceof LaspSessionError) throw error
      throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "新建并附着 LASP Scene 失败。"))
    }
  }

  async function deliverMessageOrInteraction(
    payload: Record<string, unknown>,
    isInteractionResponse: boolean,
    deadlineMs: number | null = resolveDeadlineMs(payload),
  ) {
    const workspacePath = asNonEmptyString(payload.workspace_path, "workspace_path")
    const sceneId = asNonEmptyString(payload.scene_id, "scene_id")
    const clientMessageId = asNonEmptyString(payload.client_message_id, "client_message_id")
    const userMessage = typeof payload.user_message === "string" ? payload.user_message.trim() : ""
    const attachments = parseAttachments(payload.attachments)
    if (!userMessage && attachments.length === 0) {
      throw new LaspSessionError("INVALID_PAYLOAD", "user_message 与 attachments 不能同时为空。")
    }
    const llmPolicyGroupId = typeof payload.llm_policy_group_id === "string" && payload.llm_policy_group_id.trim()
      ? payload.llm_policy_group_id.trim()
      : null
    const selectedOptionId = typeof payload.selected_option_id === "string" && payload.selected_option_id.trim()
      ? payload.selected_option_id.trim()
      : undefined
    const messageMetadata = asRecord(payload.message_metadata)

    return withLock(`scene:${sceneId}`, async () => {
      const { workspacePath: canonicalWs } = await ensureWorkspaceReady(workspacePath, deadlineMs)
      assertWithinDeadline(deadlineMs, "准备投递会话")
      const slice = await ensureSceneAttached({
        sceneId,
        workspacePath: canonicalWs,
        llmPolicyGroupId,
        activateTab: false,
      })
      const expectedId = typeof payload.expected_runtime_instance_id === "string"
        ? payload.expected_runtime_instance_id.trim() : ""
      const rootId = slice.rootAgentInstanceId ?? slice.agentInstance?.instance_id
      const agentInstance = rootId ? slice.agentInstances?.[rootId] ?? slice.agentInstance : null
      if (!agentInstance || agentInstance.instance_id !== rootId || (expectedId && expectedId !== rootId)) {
        throw new LaspSessionError("INSTANCE_NOT_FOUND", "目标场景的受管实例已变化。")
      }
      const pending = deps.getPendingInteraction(sceneId, agentInstance.instance_id)
      let interactionSelection: InteractionSelection | undefined
      if (isInteractionResponse) {
        if (!pending?.status_version || pending.interaction_id !== payload.interaction_id
          || pending.status_version !== agentInstance.status_version) {
          throw new LaspSessionError("INTERACTION_NOT_FOUND", "当前询问不存在或已失效。")
        }
        interactionSelection = {
          interactionMessageId: pending.eventId, interactionId: pending.interaction_id,
          statusVersion: pending.status_version, optionId: selectedOptionId,
        }
      } else if (pending || agentInstance.waiting_reason === "user_input") {
        throw new LaspSessionError("INTERACTION_PENDING", "请先答复当前询问。")
      }

      let response: AgentMessageSubmissionResponse
      try {
        response = await deps.sendUserMessage({
          sceneId,
          instanceId: agentInstance.instance_id,
          streamId: slice.streamId,
          message: userMessage,
          attachments,
          clientMessageId,
          interactionSelection,
          messageMetadata,
        })
      } catch (error) {
        const status = asHttpStatus(error)
        if (status === 404) {
          throw new LaspSessionError("INSTANCE_NOT_FOUND", errorMessageOf(error, `Agent 实例不存在: ${agentInstance.instance_id}`))
        }
        if (status === 409) {
          throw new LaspSessionError("INVALID_PAYLOAD", errorMessageOf(error, "当前会话状态不允许投递该消息。"))
        }
        throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "前端发送消息失败。"))
      }

      return {
        scene_id: sceneId,
        agent_instance_id: response.agent_instance_id,
        task_id: response.task_id,
        pending_message_id: response.pending_message_id,
        queued_for_later: Boolean(response.queued_for_later),
      }
    }, deadlineMs)
  }

  async function endSessionTask(payload: Record<string, unknown>, deadlineMs: number | null = resolveDeadlineMs(payload)) {
    const workspacePath = asNonEmptyString(payload.workspace_path, "workspace_path")
    const sceneId = asNonEmptyString(payload.scene_id, "scene_id")
    const forceAbort = Boolean(payload.force_abort)

    return withLock(`scene:${sceneId}`, async () => {
      const { workspacePath: canonicalWs } = await ensureWorkspaceReady(workspacePath, deadlineMs)
      let sceneRecord: Scene
      try {
        sceneRecord = await deps.getScene(canonicalWs, sceneId)
      } catch (error) {
        if (asHttpStatus(error) === 404) {
          throw new LaspSessionError("INSTANCE_NOT_FOUND", `目标 Scene 不存在: ${sceneId}`)
        }
        throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "校验 Scene 状态失败。"))
      }
      if (sceneRecord.status === "archived") {
        throw new LaspSessionError("INSTANCE_NOT_FOUND", `目标 Scene 已归档: ${sceneId}`)
      }

      const tryComplete = async (): Promise<
        | { kind: "done"; result: CompleteCurrentSceneTaskResponse }
        | { kind: "busy"; message: string }
      > => {
        try {
          const result = await deps.completeCurrentSceneTask(sceneId, canonicalWs)
          if (result.outcome === "running_agents") {
            return { kind: "busy", message: result.message || "当前 Scene 有正在运行的 Agent。" }
          }
          return { kind: "done", result }
        } catch (error) {
          if (asHttpStatus(error) === 409) {
            return { kind: "busy", message: errorMessageOf(error, "当前 Scene 有正在运行的 Agent。") }
          }
          if (asHttpStatus(error) === 404) {
            throw new LaspSessionError("INSTANCE_NOT_FOUND", errorMessageOf(error, `Scene 不存在: ${sceneId}`))
          }
          throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "结束当前任务失败。"))
        }
      }

      assertWithinDeadline(deadlineMs, "结束受管会话任务")
      let attempt = await tryComplete()
      if (attempt.kind === "busy") {
        if (!forceAbort) {
          throw new LaspSessionError(
            "INSTANCE_BUSY",
            `${attempt.message}；如需强制结束，请传入 force_abort=true。`,
          )
        }
        try {
          await deps.stopScene(sceneId, { workspace_path: canonicalWs })
        } catch (error) {
          if (asHttpStatus(error) !== 404) {
            throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "强制停止运行中任务失败。"))
          }
        }
        for (const delayMs of FORCE_ABORT_RETRY_DELAYS_MS) {
          const rem = assertWithinDeadline(deadlineMs, "等待强制停止收敛")
          await sleep(rem === null ? delayMs : Math.min(delayMs, rem))
          assertWithinDeadline(deadlineMs, "等待强制停止收敛")
          attempt = await tryComplete()
          if (attempt.kind === "done") break
        }
        if (attempt.kind === "busy") {
          throw new LaspSessionError(
            "INSTANCE_BUSY",
            "已下发停止信号，但运行中 Agent 尚未完成收敛，请稍后重试结束任务。",
          )
        }
      }

      return {
        scene_id: sceneId,
        outcome: attempt.result.outcome,
        task_id: attempt.result.task_id,
        root_agent_instance_id: attempt.result.root_agent_instance_id,
      }
    }, deadlineMs)
  }

  async function deleteSession(payload: Record<string, unknown>, deadlineMs: number | null = resolveDeadlineMs(payload)) {
    const workspacePath = asNonEmptyString(payload.workspace_path, "workspace_path")
    const sceneId = asNonEmptyString(payload.scene_id, "scene_id")

    return withLock(`scene:${sceneId}`, async () => {
      const { workspacePath: canonicalWs, project } = await ensureWorkspaceReady(workspacePath, deadlineMs)
      assertWithinDeadline(deadlineMs, "删除受管会话")
      try {
        await deps.stopScene(sceneId, { workspace_path: canonicalWs })
      } catch (error) {
        if (asHttpStatus(error) !== 404) {
          throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "停止场景运行任务失败。"))
        }
      }

      if (deps.getSceneSlice(sceneId)) {
        deps.closeSceneTab(sceneId)
      }

      try {
        await deps.deleteScene(canonicalWs, sceneId)
      } catch (error) {
        if (asHttpStatus(error) !== 404) {
          throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "归档 Scene 失败。"))
        }
      }

      deps.removeSceneListCache(project.project_id, sceneId)
      if (deps.getSceneSlice(sceneId)) {
        deps.closeSceneTab(sceneId)
      }
      return {
        scene_id: sceneId,
        archived: true,
      }
    }, deadlineMs)
  }

  async function interruptSession(payload: Record<string, unknown>, deadlineMs: number | null = resolveDeadlineMs(payload)) {
    const workspacePath = asNonEmptyString(payload.workspace_path, "workspace_path")
    const sceneId = asNonEmptyString(payload.scene_id, "scene_id")
    const fallbackRuntimeId = typeof payload.runtime_instance_id === "string" && payload.runtime_instance_id.trim()
      ? payload.runtime_instance_id.trim()
      : null

    return withLock(`scene:${sceneId}`, async () => {
      await ensureWorkspaceReady(workspacePath, deadlineMs)
      assertWithinDeadline(deadlineMs, "中断受管会话")
      const slice = deps.getSceneSlice(sceneId)
      const runtimeInstanceId = slice?.agentInstance?.instance_id ?? fallbackRuntimeId
      if (!runtimeInstanceId) {
        return { scene_id: sceneId, interrupted: false }
      }
      try {
        const res = await deps.interruptAgentInstance(runtimeInstanceId, { reason: "lasp_interrupt" })
        return {
          scene_id: sceneId,
          interrupted: Boolean(res.interrupt_requested),
        }
      } catch (error) {
        if (asHttpStatus(error) === 404) {
          return { scene_id: sceneId, interrupted: false }
        }
        throw new LaspSessionError("FRONTEND_COMMAND_FAILED", errorMessageOf(error, "中断 Agent 执行失败。"))
      }
    }, deadlineMs)
  }

  async function executeRequest(requestType: string, rawPayload: Record<string, unknown>) {
    const payload = asRecord(rawPayload)
    const deadlineMs = resolveDeadlineMs(payload)
    switch (requestType) {
      case "ensure_workspace":
        return await ensureWorkspace(payload, deadlineMs)
      case "session.create":
        return await createSession(payload, deadlineMs)
      case "session.send_message":
        return await deliverMessageOrInteraction(payload, false, deadlineMs)
      case "session.respond_interaction":
        return await deliverMessageOrInteraction(payload, true, deadlineMs)
      case "session.reset":
        return await endSessionTask(payload, deadlineMs)
      case "session.delete":
        return await deleteSession(payload, deadlineMs)
      case "session.interrupt":
        return await interruptSession(payload, deadlineMs)
      default:
        throw new LaspSessionError("INVALID_PAYLOAD", `未知的前端 LASP 操作类型: ${requestType}`)
    }
  }

  return {
    ensureWorkspace,
    createSession,
    sendMessage: (payload: Record<string, unknown>) => deliverMessageOrInteraction(payload, false),
    respondInteraction: (payload: Record<string, unknown>) => deliverMessageOrInteraction(payload, true),
    endSessionTask,
    deleteSession,
    interruptSession,
    executeRequest,
  }
}
