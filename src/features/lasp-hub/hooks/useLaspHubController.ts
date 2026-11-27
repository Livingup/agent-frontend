import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { listLlmExecutionPolicies } from "@/features/settings/settingsApi"
import { useAppConfirm, useAppNotification } from "@/shared/interaction/AppInteractionProvider"
import {
  createLaspManagedInstance,
  deleteLaspManagedInstance,
  interruptLaspManagedInstance,
  replyLaspInstanceInteraction,
  resetLaspManagedInstance,
  submitLaspComposerMessage,
  updateLaspHubSettings,
} from "../api/laspHubApi"
import { instanceDisplayName } from "../model/laspHubRules"
import { useLaspHubStore } from "../model/laspHubStore"
import type { ManagedLaspInstance } from "../model/laspHubTypes"
import { LaspHubEventCoordinator } from "../runtime/laspHubEventCoordinator"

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
  const limits = useLaspHubStore((s) => s.limits)
  const filterInstanceId = useLaspHubStore((s) => s.filterInstanceId)
  const highlightedInstanceId = useLaspHubStore((s) => s.highlightedInstanceId)
  const pinnedTargetInstanceId = useLaspHubStore((s) => s.pinnedTargetInstanceId)

  const setFilterInstanceId = useLaspHubStore((s) => s.setFilterInstanceId)
  const setHighlightedInstanceId = useLaspHubStore((s) => s.setHighlightedInstanceId)
  const setPinnedTargetInstanceId = useLaspHubStore((s) => s.setPinnedTargetInstanceId)
  const updateStoreSettings = useLaspHubStore((s) => s.updateSettings)
  const appendMessage = useLaspHubStore((s) => s.appendMessage)

  const [sending, setSending] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [createInitialClientId, setCreateInitialClientId] = useState<string | null>(null)

  const { data: policies = [] } = useQuery({
    queryKey: ["llm", "execution-policies"],
    queryFn: listLlmExecutionPolicies,
  })

  useEffect(() => {
    const coordinator = new LaspHubEventCoordinator()
    void coordinator.start()
    return () => {
      coordinator.dispose()
    }
  }, [])

  function locateInstanceInTree(instanceId: string) {
    setHighlightedInstanceId(instanceId)
    setTimeout(() => {
      const current = useLaspHubStore.getState().highlightedInstanceId
      if (current === instanceId) {
        useLaspHubStore.getState().setHighlightedInstanceId(null)
      }
    }, 2400)
  }

  function resolveInstanceById(instanceId: string): ManagedLaspInstance | null {
    return instances.find((i) => i.instance_id === instanceId) ?? null
  }

  async function handleSelectRouterPolicy(policyGroupId: string) {
    try {
      const updated = await updateLaspHubSettings({
        router_llm_policy_group_id: policyGroupId || null,
      })
      updateStoreSettings(updated)
    } catch (err) {
      notify({
        title: "更新路由策略组失败",
        message: err instanceof Error ? err.message : "请重试",
        tone: "error",
      })
    }
  }

  async function handleSendComposerMessage(payload: {
    content: string
    targetInstanceId: string | null
    attachmentIds: string[]
  }) {
    setSending(true)
    try {
      const res = await submitLaspComposerMessage({
        content: payload.content,
        target_instance_id: payload.targetInstanceId,
        attachment_ids: payload.attachmentIds,
      })
      for (const m of res.messages ?? []) {
        appendMessage(m)
      }
      if (res.error) {
        notify({
          title: "路由管家执行异常",
          message: res.error,
          tone: "warning",
        })
      }
    } finally {
      setSending(false)
    }
  }

  async function handleCreateInstance(payload: {
    client_id: string
    agent_id: string
    workspace_path: string
    nickname?: string
  }) {
    const res = await createLaspManagedInstance(payload)
    useLaspHubStore.getState().upsertInstance(res.instance)
    notify({
      title: "受管实例已创建",
      message: `${instanceDisplayName(res.instance)} 已接入群聊与监控树。`,
      tone: "success",
    })
  }

  async function handleInterrupt(instanceOrId: ManagedLaspInstance | string) {
    const targetId = typeof instanceOrId === "string" ? instanceOrId : instanceOrId.instance_id
    try {
      await interruptLaspManagedInstance(targetId)
      notify({ title: "已发送中断信号", message: targetId, tone: "info" })
    } catch (err) {
      notify({
        title: "中断失败",
        message: err instanceof Error ? err.message : "操作失败",
        tone: "error",
      })
    }
  }

  async function handleReset(instanceOrId: ManagedLaspInstance | string) {
    const inst =
      typeof instanceOrId === "string" ? resolveInstanceById(instanceOrId) : instanceOrId
    if (!inst) return
    const isBusy = inst.state === "executing" || inst.state === "waiting_interaction"
    const confirmed = await confirm({
      title: "重置受管会话上下文",
      description: isBusy
        ? `「${instanceDisplayName(inst)}」当前处于 ${inst.state} 状态。确认强行中止当前执行并清空上下文进入新一轮 epoch 吗？`
        : `确认清空「${instanceDisplayName(inst)}」当前会话历史并重置上下文吗？`,
      confirmLabel: isBusy ? "中止并重置" : "确认重置",
      cancelLabel: "取消",
      tone: "warning",
    })
    if (!confirmed) return
    try {
      await resetLaspManagedInstance(inst.instance_id, isBusy)
      notify({
        title: "会话上下文已重置",
        message: `${instanceDisplayName(inst)} 已进入新纪元。`,
        tone: "success",
      })
    } catch (err) {
      notify({
        title: "重置失败",
        message: err instanceof Error ? err.message : "操作失败",
        tone: "error",
      })
    }
  }

  async function handleDelete(instanceOrId: ManagedLaspInstance | string) {
    const inst =
      typeof instanceOrId === "string" ? resolveInstanceById(instanceOrId) : instanceOrId
    const targetId = typeof instanceOrId === "string" ? instanceOrId : instanceOrId.instance_id
    const confirmed = await confirm({
      title: "删除受管会话实例",
      description: `确认删除并解绑「${inst ? instanceDisplayName(inst) : targetId}」？此操作会关闭受管底层会话并移除相关临时记录。`,
      confirmLabel: "删除实例",
      cancelLabel: "取消",
      tone: "danger",
    })
    if (!confirmed) return
    try {
      await deleteLaspManagedInstance(targetId)
      useLaspHubStore.getState().markInstanceDeleted(targetId)
      notify({ title: "已删除受管实例", message: targetId, tone: "info" })
    } catch (err) {
      notify({
        title: "删除失败",
        message: err instanceof Error ? err.message : "操作失败",
        tone: "error",
      })
    }
  }

  async function handleReplyInteraction(
    instanceId: string,
    interactionId: string,
    replyText: string,
  ) {
    try {
      const res = await replyLaspInstanceInteraction(instanceId, {
        interaction_id: interactionId,
        reply_text: replyText,
      })
      if (res.message) {
        appendMessage(res.message)
      }
      const inst = resolveInstanceById(instanceId)
      if (inst) {
        useLaspHubStore
          .getState()
          .markInteractionResolved(instanceId, inst.active_epoch, interactionId)
      }
    } catch (err) {
      notify({
        title: "回复交互提问失败",
        message: err instanceof Error ? err.message : "操作失败",
        tone: "error",
      })
    }
  }

  return {
    hydrated,
    loading,
    sseState,
    errorMessage,
    settings,
    clients,
    instances,
    messages,
    limits,
    policies,
    filterInstanceId,
    highlightedInstanceId,
    pinnedTargetInstanceId,
    sending,
    settingsOpen,
    createOpen,
    createInitialClientId,
    setSettingsOpen,
    setCreateOpen,
    setCreateInitialClientId,
    setFilterInstanceId,
    setPinnedTargetInstanceId,
    locateInstanceInTree,
    updateStoreSettings,
    handleSelectRouterPolicy,
    handleSendComposerMessage,
    handleCreateInstance,
    handleInterrupt,
    handleReset,
    handleDelete,
    handleReplyInteraction,
  }
}
