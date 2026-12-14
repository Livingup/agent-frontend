import { useQuery } from "@tanstack/react-query"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"

import { listLlmExecutionPolicies } from "@/features/settings/settingsApi"
import { HttpError } from "@/shared/api/httpClient"
import { useAppConfirm, useAppNotification } from "@/shared/interaction/AppInteractionProvider"
import { performanceMonitor } from "@/shared/performance/performanceMonitor"
import { createClientId } from "@/shared/utils/clientId"
import {
  cancelLaspDispatch,
  deleteLaspManagedInstance,
  fetchLaspHubMessagesPage,
  fetchLaspHubSettings,
  getLaspHubDiscoveryUrl,
  interruptLaspManagedInstance,
  resetLaspManagedInstance,
  respondLaspInstanceInteraction,
  retryLaspDispatch,
  rotateLaspHubApiKey,
  submitLaspComposerMessage,
  submitLaspDispatchClarification,
  updateLaspHubSettings,
  uploadLaspHubAttachment,
} from "../api/laspHubApi"
import {
  buildInteractionKey,
  getInstanceActionAvailability,
  instanceDisplayName,
  isInteractionTimedOut,
  type InstanceAction,
} from "../model/laspHubRules"
import { LASP_HUB_MESSAGE_PAGE_SIZE, useLaspHubStore } from "../model/laspHubStore"
import type {
  HubInteractionAnswerPayload,
  ManagedLaspInstance,
} from "../model/laspHubTypes"
import { LaspHubEventCoordinator } from "../runtime/laspHubEventCoordinator"

function extractRpcErrorDetail(err: unknown): {
  errorCode: string | null
  message: string
  status: number | null
} {
  if (err instanceof HttpError) {
    const body = err.body as
      | { detail?: { error_code?: unknown; message?: unknown }; error_code?: unknown; message?: unknown }
      | null
      | undefined
    const detail = body?.detail && typeof body.detail === "object" ? body.detail : body
    const rawCode = detail && typeof detail.error_code === "string" ? detail.error_code : null
    const rawMsg =
      detail && typeof detail.message === "string" && detail.message.trim()
        ? detail.message
        : err.message
    const inferredCode = rawCode ?? (err.status === 504 ? "DELIVERY_UNCERTAIN" : null)
    return { errorCode: inferredCode, message: rawMsg, status: err.status }
  }
  const msg = err instanceof Error ? err.message : "提交交互失败"
  const maybeTimeout = /timeout|aborted|timed out/i.test(msg)
  return {
    errorCode: maybeTimeout ? "DELIVERY_UNCERTAIN" : null,
    message: msg,
    status: null,
  }
}

type ActionHandoff = {
  beforeConfirm?: () => Promise<boolean>
  focusFallback: () => HTMLElement | null
}

function currentTarget(id: string) {
  const state = useLaspHubStore.getState()
  const instance = state.instances.find((item) => item.instance_id === id && !item.deleted)
  if (!instance) return null
  const client = state.clients.find((item) => item.client_id === instance.client_id)
  return {
    clientId: instance.client_id,
    epoch: instance.active_epoch,
    name: instanceDisplayName(instance),
    allowed: getInstanceActionAvailability(client, instance),
  }
}

export function useLaspHubController() {
  const confirm = useAppConfirm()
  const { notify } = useAppNotification()

  const hydrated = useLaspHubStore((s) => s.hydrated)
  const loading = useLaspHubStore((s) => s.loading)
  const sseState = useLaspHubStore((s) => s.sseState)
  const errorMessage = useLaspHubStore((s) => s.errorMessage)
  const settings = useLaspHubStore((s) => s.settings)
  const clients = useLaspHubStore((s) => s.clients)
  const instances = useLaspHubStore((s) => s.instances)
  const messages = useLaspHubStore((s) => s.messages)
  const isViewingHistory = useLaspHubStore((s) => s.isViewingHistory)
  const hasNewerUnloadedMessages = useLaspHubStore((s) => s.hasNewerUnloadedMessages)
  const unseenNewerMessageCount = useLaspHubStore((s) => s.unseenNewerMessageCount)
  const firstItemIndex = useLaspHubStore((s) => s.firstItemIndex)
  const messagePageHasMore = useLaspHubStore((s) => s.messagePageHasMore)
  const loadingOlderMessages = useLaspHubStore((s) => s.loadingOlderMessages)
  const olderMessagesError = useLaspHubStore((s) => s.olderMessagesError)
  const dispatches = useLaspHubStore((s) => s.dispatches)
  const systemErrors = useLaspHubStore((s) => s.systemErrors)
  const interactionSubmissions = useLaspHubStore((s) => s.interactionSubmissions)
  const draftRestore = useLaspHubStore((s) => s.draftRestore)
  const limits = useLaspHubStore((s) => s.limits)
  const filterInstanceId = useLaspHubStore((s) => s.filterInstanceId)
  const highlightedInstanceId = useLaspHubStore((s) => s.highlightedInstanceId)
  const pinnedTargetInstanceId = useLaspHubStore((s) => s.pinnedTargetInstanceId)

  const setFilterInstanceId = useLaspHubStore((s) => s.setFilterInstanceId)
  const setPinnedTargetInstanceId = useLaspHubStore((s) => s.setPinnedTargetInstanceId)
  const setViewingHistory = useLaspHubStore((s) => s.setViewingHistory)
  const updateStoreSettings = useLaspHubStore((s) => s.updateSettings)
  const upsertDispatch = useLaspHubStore((s) => s.upsertDispatch)
  const removeDispatch = useLaspHubStore((s) => s.removeDispatch)
  const clearSystemErrorsForDispatch = useLaspHubStore((s) => s.clearSystemErrorsForDispatch)
  const setInteractionSubmission = useLaspHubStore((s) => s.setInteractionSubmission)
  const setDraftRestore = useLaspHubStore((s) => s.setDraftRestore)

  const [sending, setSending] = useState(false)
  const [busyDispatchIds, setBusyDispatchIds] = useState<string[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [hubApiKey, setHubApiKey] = useState<string | null>(null)
  const [credentialsLoading, setCredentialsLoading] = useState(false)
  const [rotatingKey, setRotatingKey] = useState(false)
  const [credentialsError, setCredentialsError] = useState<string | null>(null)

  const coordinatorRef = useRef<LaspHubEventCoordinator | null>(null)
  const discoveryUrl = getLaspHubDiscoveryUrl()

  const { data: policies = [] } = useQuery({
    queryKey: ["llm", "execution-policies"],
    queryFn: listLlmExecutionPolicies,
  })

  useEffect(() => {
    const unregisterGauges = performanceMonitor.registerGaugeProvider("lasp-hub", () => {
      const s = useLaspHubStore.getState()
      return [
        { name: "lasp_hub.store.messages_count", value: s.messages.length, unit: "count" },
        { name: "lasp_hub.store.messages_approx_bytes", value: s.messagesApproxBytes, unit: "bytes" },
        { name: "lasp_hub.store.dispatches_count", value: s.dispatches.length, unit: "count" },
        { name: "lasp_hub.store.system_errors_count", value: s.systemErrors.length, unit: "count" },
        { name: "lasp_hub.store.viewing_history", value: s.isViewingHistory ? 1 : 0, unit: "count" },
      ]
    })
    const coordinator = new LaspHubEventCoordinator()
    coordinatorRef.current = coordinator
    void coordinator.start()
    return () => {
      unregisterGauges()
      coordinatorRef.current = null
      coordinator.dispose()
    }
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    let cancelled = false
    setCredentialsLoading(true)
    setCredentialsError(null)
    fetchLaspHubSettings(true)
      .then((hubCfg) => {
        if (cancelled) return
        updateStoreSettings(hubCfg)
        setHubApiKey(hubCfg.api_key ?? null)
      })
      .catch((err) => {
        if (!cancelled) {
          setCredentialsError(err instanceof Error ? err.message : "加载接入凭据失败")
        }
      })
      .finally(() => {
        if (!cancelled) setCredentialsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [settingsOpen, updateStoreSettings])

  const commands = useRef(new Map<string, symbol>())
  const [busyInstanceIds, setBusyInstanceIds] = useState<ReadonlySet<string>>(new Set())
  useLayoutEffect(() => {
    const active = commands.current
    return () => active.clear()
  }, [])

  async function handleSelectRouterPolicy(policyGroupId: string) {
    try {
      const updated = await updateLaspHubSettings({
        router_llm_policy_group_id: policyGroupId || null,
      })
      updateStoreSettings(updated)
    } catch (err) {
      notify({
        title: "更新路由管家策略失败",
        message: err instanceof Error ? err.message : "请重试",
        tone: "error",
      })
    }
  }

  async function handleRotateHubApiKey() {
    setRotatingKey(true)
    setCredentialsError(null)
    try {
      const next = await rotateLaspHubApiKey()
      updateStoreSettings(next)
      setHubApiKey(next.api_key ?? null)
      notify({
        title: "已轮换 Hub API Key",
        message: "新的密钥已生效，外部局域网客户端需更新凭据。",
        tone: "success",
      })
    } catch (err) {
      setCredentialsError(err instanceof Error ? err.message : "轮换 API Key 失败")
    } finally {
      setRotatingKey(false)
    }
  }

  async function handleCopyCredential(value: string, label: string) {
    if (!value) return
    try {
      await navigator.clipboard?.writeText(value)
      notify({
        title: `已复制${label}`,
        message: "内容已复制到剪贴板。",
        tone: "success",
      })
    } catch {
      notify({ title: `复制${label}失败`, message: "请手动复制文本内容。", tone: "warning" })
    }
  }

  async function handleSendComposerMessage(payload: {
    content: string
    routerInstruction?: string | null
    targetInstanceId: string | null
    attachmentIds: string[]
  }) {
    setSending(true)
    try {
      const res = await submitLaspComposerMessage({
        content: payload.content,
        router_instruction: payload.routerInstruction ?? null,
        target_instance_id: payload.targetInstanceId,
        attachment_ids: payload.attachmentIds,
      })
      if (res.dispatch) {
        upsertDispatch(res.dispatch)
      }
    } finally {
      setSending(false)
    }
  }

  function markDispatchBusy(dispatchId: string, busy: boolean) {
    setBusyDispatchIds((prev) =>
      busy
        ? (prev.includes(dispatchId) ? prev : [...prev, dispatchId])
        : prev.filter((id) => id !== dispatchId),
    )
  }

  async function handleRetryDispatch(dispatchId: string) {
    markDispatchBusy(dispatchId, true)
    try {
      const res = await retryLaspDispatch(dispatchId)
      if (res.dispatch) {
        upsertDispatch(res.dispatch)
      }
      clearSystemErrorsForDispatch(dispatchId)
    } catch (err) {
      notify({
        title: "重试失败",
        message: err instanceof Error ? err.message : "请稍后再试",
        tone: "error",
      })
    } finally {
      markDispatchBusy(dispatchId, false)
    }
  }

  async function handleClarifyDispatch(
    dispatchId: string,
    payload: {
      clarification_id?: string | null
      action: "select_instance" | "create_instance" | "approve_tool" | "reject_tool"
      target_instance_id?: string | null
      client_id?: string | null
      agent_id?: string | null
      workspace_path?: string | null
      nickname?: string | null
      rejection_reason?: string | null
    },
  ) {
    markDispatchBusy(dispatchId, true)
    try {
      const res = await submitLaspDispatchClarification(dispatchId, payload)
      if (res.dispatch) {
        upsertDispatch(res.dispatch)
      }
    } catch (err) {
      const extracted = extractRpcErrorDetail(err)
      notify({
        title: "提交路由确认失败",
        message: extracted.message,
        tone: "error",
      })
      throw err
    } finally {
      markDispatchBusy(dispatchId, false)
    }
  }

  async function handleCancelDispatch(dispatchId: string) {
    markDispatchBusy(dispatchId, true)
    try {
      await cancelLaspDispatch(dispatchId, false)
      removeDispatch(dispatchId)
      clearSystemErrorsForDispatch(dispatchId)
    } catch (err) {
      notify({
        title: "取消失败",
        message: err instanceof Error ? err.message : "请稍后再试",
        tone: "error",
      })
    } finally {
      markDispatchBusy(dispatchId, false)
    }
  }

  async function handleReeditDispatch(dispatchId: string) {
    markDispatchBusy(dispatchId, true)
    try {
      const res = await cancelLaspDispatch(dispatchId, true)
      removeDispatch(dispatchId)
      clearSystemErrorsForDispatch(dispatchId)
      if (res.restore) {
        setDraftRestore(res.restore)
        if (res.restore.mode === "direct" && res.restore.target_instance_id) {
          setPinnedTargetInstanceId(res.restore.target_instance_id)
        }
      }
    } catch (err) {
      notify({
        title: "退回编辑失败",
        message: err instanceof Error ? err.message : "请稍后再试",
        tone: "error",
      })
    } finally {
      markDispatchBusy(dispatchId, false)
    }
  }

  function consumeDraftRestore() {
    setDraftRestore(null)
  }

  async function handleUploadAttachment(body: {
    kind: "image" | "pdf"
    name: string
    mime_type?: string | null
    base64_content: string
  }) {
    return uploadLaspHubAttachment(body)
  }

  const handleInstanceAction = useCallback(async (
    action: InstanceAction,
    instanceOrId: ManagedLaspInstance | string,
    handoff: ActionHandoff,
  ) => {
    const id = typeof instanceOrId === "string" ? instanceOrId : instanceOrId.instance_id
    const active = commands.current
    if (active.has(id)) return false
    const changed = () => {
      notify({ title: "会话状态已变化", message: "请核对当前会话后重新发起操作。", tone: "warning" })
      return false
    }
    const target = currentTarget(id)
    if (!target?.allowed[action]) return changed()
    if (action === "mention") {
      setPinnedTargetInstanceId(id)
      return true
    }

    const { clientId, epoch, name, allowed: { busy } } = target
    const token = Symbol()
    active.set(id, token)
    setBusyInstanceIds(new Set(active.keys()))
    const live = () => active.get(id) === token
    const recheck = () => {
      if (!live()) return false
      const latest = currentTarget(id)
      if (latest?.clientId !== clientId || latest.epoch !== epoch || !latest.allowed[action]
        || (action === "reset" && busy !== latest.allowed.busy)) return changed()
      return true
    }
    const verb = { interrupt: "中断", reset: "重置", delete: "删除" }[action]
    const uncertain = () => {
      notify({ title: `${verb}结果未确认`, message: "请等待实时更新或重连后核对会话状态。", tone: "warning" })
      return false
    }
    try {
      if (action !== "interrupt") {
        if (handoff.beforeConfirm && !(await handoff.beforeConfirm())) return false
        if (!recheck()) return false
        const confirmed = await confirm({
          ...(action === "reset" ? {
            title: "结束并重置受管会话",
            description: busy
              ? `「${name}」当前处于执行或等待响应状态。确认强行中止当前执行，并清空历史消息、会话标题与任务内容摘要吗？`
              : `确认结束「${name}」当前会话，并清空历史消息、会话标题与任务内容摘要吗？`,
            confirmLabel: busy ? "中止并重置" : "结束并重置",
            tone: "warning" as const,
          } : {
            title: "删除受管会话实例",
            description: `确认删除并解绑「${name}」？此操作会关闭受管底层会话并移除相关临时记录，且不可恢复。`,
            confirmLabel: "删除实例",
            tone: "danger" as const,
          }),
          cancelLabel: "取消",
          focusFallback: handoff.focusFallback,
          preferFocusFallback: Boolean(handoff.beforeConfirm),
        })
        if (!live()) return false
        if (document.activeElement === document.body) handoff.focusFallback()?.focus({ preventScroll: true })
        if (!confirmed || !recheck()) return false
      }

      if (action === "delete") {
        const result = await deleteLaspManagedInstance(id)
        if (!live()) return false
        if (result?.instance_id !== id || typeof result.deleted !== "boolean") return uncertain()
        const current = currentTarget(id)
        if (current && (current.epoch !== epoch || current.clientId !== clientId)) return uncertain()
        if (current) useLaspHubStore.getState().markInstanceDeleted(id)
        notify({ title: result.deleted ? "已删除受管实例" : "会话已不存在", message: name, tone: "info" })
        return result.deleted
      }

      const result = action === "reset"
        ? await resetLaspManagedInstance(id, busy)
        : await interruptLaspManagedInstance(id)
      if (!live()) return false
      const instance = result?.instance
      if (instance?.instance_id !== id || instance.client_id !== clientId || instance.deleted
        || !Number.isInteger(instance.active_epoch)) return uncertain()
      if (action === "interrupt") {
        if (instance.active_epoch !== epoch) return uncertain()
        notify({ title: "已发送中断信号", message: name, tone: "info" })
      } else {
        if (instance.active_epoch <= epoch) return uncertain()
        // An earlier SSE may already have advanced, updated or removed this session.
        const current = currentTarget(id)
        if (current?.epoch === epoch && current.clientId === clientId) {
          useLaspHubStore.getState().resetInstanceEpoch(instance, epoch)
        }
        notify({ title: "会话已结束并重置", message: `${name} 已清空历史、标题与摘要，进入新会话纪元。`, tone: "success" })
      }
      return true
    } catch (error) {
      if (!live()) return false
      const { status, errorCode, message } = extractRpcErrorDetail(error)
      if (!status || status === 408 || status >= 500 || errorCode === "DELIVERY_UNCERTAIN") return uncertain()
      notify({ title: `${verb}失败`, message, tone: "error" })
      return false
    } finally {
      if (live()) {
        active.delete(id)
        setBusyInstanceIds(new Set(active.keys()))
      }
    }
  }, [confirm, notify, setPinnedTargetInstanceId])

  function handleUpdateInteractionDraft(key: string, answers: HubInteractionAnswerPayload[]) {
    const current = useLaspHubStore.getState().interactionSubmissions[key]
    if (current?.phase === "submitting" || current?.phase === "unknown") return
    setInteractionSubmission(key, {
      phase: current?.phase === "error" ? "error" : "idle",
      requestId: createClientId("ir"),
      lastAction: current?.lastAction ?? "submit",
      draftAnswers: answers,
      errorCode: current?.errorCode ?? null,
      errorMessage: current?.errorMessage ?? null,
    })
  }

  async function handleRespondInteraction(payload: {
    instanceId: string
    epoch: number
    interactionId: string
    action: "submit" | "skip"
    answers: HubInteractionAnswerPayload[]
    reuseRequestId?: string | null
  }) {
    const key = buildInteractionKey(payload.instanceId, payload.epoch, payload.interactionId)
    const current = useLaspHubStore.getState().interactionSubmissions[key]
    if (current?.phase === "submitting") return

    const requestId = payload.reuseRequestId || createClientId("ir")
    setInteractionSubmission(key, {
      phase: "submitting",
      requestId,
      lastAction: payload.action,
      draftAnswers: payload.answers,
      errorCode: null,
      errorMessage: null,
    })
    try {
      const res = await respondLaspInstanceInteraction(payload.instanceId, {
        interaction_id: payload.interactionId,
        action: payload.action,
        answers: payload.answers,
        request_id: requestId,
      })
      useLaspHubStore.getState().markInteractionResolved(
        payload.instanceId,
        res.epoch ?? payload.epoch,
        payload.interactionId,
        {
          resolution: res.resolution,
          resolved_summary: res.resolved_summary ?? null,
          answers: res.answers,
        },
      )
    } catch (err) {
      const detail = extractRpcErrorDetail(err)
      if (detail.errorCode === "INTERACTION_NOT_FOUND") {
        const existingMsg = useLaspHubStore.getState().messages.find(
          (m) =>
            m.instance_id === payload.instanceId
            && (m.epoch ?? 1) === payload.epoch
            && m.interaction_id === payload.interactionId,
        )
        if (existingMsg?.interaction_resolved) {
          useLaspHubStore.getState().setInteractionSubmission(key, null)
          return
        }
        const timedOut = existingMsg ? isInteractionTimedOut(existingMsg) : false
        useLaspHubStore.getState().markInteractionResolved(
          payload.instanceId,
          payload.epoch,
          payload.interactionId,
          {
            resolution: timedOut ? "expired" : "external",
            resolved_summary:
              detail.message
              || (timedOut
                ? "已超过等待时限，本次询问已作废，未提交任何回答"
                : "该询问已在原端处理或已关闭。"),
          },
        )
        return
      }
      if (detail.errorCode === "DELIVERY_UNCERTAIN") {
        setInteractionSubmission(key, {
          phase: "unknown",
          requestId,
          lastAction: payload.action,
          draftAnswers: payload.answers,
          errorCode: "DELIVERY_UNCERTAIN",
          errorMessage: detail.message,
        })
        return
      }
      setInteractionSubmission(key, {
        phase: "error",
        requestId,
        lastAction: payload.action,
        draftAnswers: payload.answers,
        errorCode: detail.errorCode,
        errorMessage: detail.message,
      })
    }
  }

  async function handleLoadOlderMessages() {
    const state = useLaspHubStore.getState()
    if (
      state.filterInstanceId !== null
      || state.loadingOlderMessages
      || !state.messagePageHasMore
      || state.messageNextBeforeOrderNs == null
      || !state.messageNextBeforeEntryId
    ) {
      return
    }
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now()
    let outcome: "ok" | "stale" | "error" = "ok"
    const expectedGeneration = state.generation
    const beforeOrderNs = state.messageNextBeforeOrderNs
    const beforeEntryId = state.messageNextBeforeEntryId
    state.setLoadingOlderMessages(true)
    state.setOlderMessagesError(null)
    try {
      const page = await fetchLaspHubMessagesPage({
        limit: LASP_HUB_MESSAGE_PAGE_SIZE,
        beforeOrderNs,
        beforeEntryId,
      })
      const applied = useLaspHubStore.getState().prependMessagesPage(page, expectedGeneration)
      if (!applied) outcome = "stale"
    } catch (err) {
      outcome = "error"
      const current = useLaspHubStore.getState()
      if (current.generation === expectedGeneration) {
        current.setLoadingOlderMessages(false)
        current.setOlderMessagesError(err instanceof Error ? err.message : "加载更早历史消息失败")
      }
    } finally {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now()
      performanceMonitor.observe("span", "lasp_hub.store.page_load", Math.max(0, now - startedAt), {
        mode: "older",
        outcome,
      })
    }
  }

  async function handleJumpToLatest() {
    const state = useLaspHubStore.getState()
    if (state.hasNewerUnloadedMessages) {
      await coordinatorRef.current?.resyncLatest()
    } else {
      state.setViewingHistory(false)
    }
  }

  return {
    hydrated,
    loading,
    sseState,
    errorMessage,
    settings,
    discoveryUrl,
    hubApiKey,
    credentialsLoading,
    credentialsError,
    rotatingKey,
    clients,
    instances,
    messages,
    isViewingHistory,
    hasNewerUnloadedMessages,
    unseenNewerMessageCount,
    firstItemIndex,
    messagePageHasMore,
    loadingOlderMessages,
    olderMessagesError,
    dispatches,
    systemErrors,
    interactionSubmissions,
    draftRestore,
    busyDispatchIds,
    limits,
    policies,
    filterInstanceId,
    highlightedInstanceId,
    pinnedTargetInstanceId,
    sending,
    settingsOpen,
    setSettingsOpen,
    setFilterInstanceId,
    setPinnedTargetInstanceId,
    setViewingHistory,
    busyInstanceIds,
    handleInstanceAction,
    handleSelectRouterPolicy,
    handleLoadOlderMessages,
    handleJumpToLatest,
    handleRotateHubApiKey,
    handleCopyCredential,
    handleUploadAttachment,
    handleSendComposerMessage,
    handleRetryDispatch,
    handleClarifyDispatch,
    handleCancelDispatch,
    handleReeditDispatch,
    consumeDraftRestore,
    handleUpdateInteractionDraft,
    handleRespondInteraction,
  }
}
