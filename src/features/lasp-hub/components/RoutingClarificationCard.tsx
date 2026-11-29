import {
  AlertCircle,
  CheckCircle2,
  Compass,
  FileText,
  FolderOpen,
  Loader2,
  Paperclip,
  Pencil,
  ShieldCheck,
  Trash2,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { appendRuntimeAccessToken } from "@/shared/api/runtimeAccess"
import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  buildInitialClarificationDraft,
  clientProductDisplayName,
  collectWorkspaceOptionsForClient,
  isClarificationDraftComplete,
  resolveClarificationClients,
  shortWorkspaceName,
  type ClarificationDraft,
} from "../model/laspHubRules"
import type {
  HubPendingDispatch,
  HubRoutingClarificationRequest,
  ManagedLaspInstance,
  RegisteredLaspClient,
} from "../model/laspHubTypes"

type RoutingClarificationCardProps = {
  dispatch: HubPendingDispatch
  clients: RegisteredLaspClient[]
  instances: ManagedLaspInstance[]
  busy: boolean
  onClarify: (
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
  ) => Promise<void>
  onReedit: (dispatchId: string) => void
  onCancel: (dispatchId: string) => void
}

function buildFallbackRequest(dispatch: HubPendingDispatch): HubRoutingClarificationRequest {
  return (
    dispatch.clarification_request ?? {
      clarification_id: "",
      reason: "请补齐该消息的目标会话或新建会话参数。",
      missing_fields: ["client_id", "agent_id", "workspace_path"],
      allow_new_instance: true,
      allow_custom_workspace: true,
      candidate_instances: [],
      candidate_clients: [],
      workspace_suggestions: [],
    }
  )
}

/**
 * 路由信息补齐卡片（单层卡片 + 结构化坐标选择）：
 * - 仅用于 RouterAgentRunner 调用 `request_routing_clarification` 暂停连续会话时；
 * - 随绑定完成即退出时间线，绝不进入持久化群聊正文或混入普通聊天问答。
 */
export function RoutingClarificationCard({
  dispatch,
  clients,
  instances,
  busy,
  onClarify,
  onReedit,
  onCancel,
}: RoutingClarificationCardProps) {
  const request = useMemo(() => buildFallbackRequest(dispatch), [dispatch])
  const candidateClients = useMemo(
    () => resolveClarificationClients(request, clients),
    [request, clients],
  )
  const liveInstancesById = useMemo(
    () => new Map(instances.filter((i) => !i.deleted).map((i) => [i.instance_id, i])),
    [instances],
  )
  const candidateInstances = useMemo(
    () =>
      request.candidate_instances.filter(
        (item) => liveInstancesById.size === 0 || liveInstancesById.has(item.instance_id),
      ),
    [liveInstancesById, request.candidate_instances],
  )

  const [draft, setDraft] = useState<ClarificationDraft>(() =>
    buildInitialClarificationDraft(request, clients),
  )
  const [rejectionReason, setRejectionReason] = useState("")
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    setDraft(buildInitialClarificationDraft(request, clients))
    setRejectionReason("")
    setSubmitError(null)
  }, [dispatch.dispatch_id, request.clarification_id])

  const isToolAuth = request.kind === "tool_authorization"
  const authOpType = request.operation_type === "delete" ? "delete" : "reset"
  const authOpHeaderTag = authOpType === "delete" ? "删除会话" : "结束 / 重置会话"
  const authOpDetailLabel = authOpType === "delete" ? "删除会话" : "结束并重置会话"
  const authTarget = request.target_instance ?? null
  const authTargetTitle =
    (authTarget?.title ?? "").trim()
    || authTarget?.instance_id
    || "未知会话"
  const authTaskSummary = (authTarget?.task_summary ?? "").trim() || "暂无任务内容摘要"
  const authWorkDir = (() => {
    if (!authTarget) return "未知工作目录"
    const product = clientProductDisplayName(authTarget.client_type, authTarget.client_id)
    return authTarget.workspace_path ? `${product} · ${authTarget.workspace_path}` : product
  })()

  const selectedClient = useMemo(
    () => candidateClients.find((c) => c.client_id === draft.clientId) ?? null,
    [candidateClients, draft.clientId],
  )

  const workspaceOptions = useMemo(
    () => collectWorkspaceOptionsForClient(request, selectedClient, instances),
    [instances, request, selectedClient],
  )

  const hasBothModes =
    candidateInstances.length > 0 && (request.allow_new_instance || candidateClients.length > 0)
  const readyToSubmit = isClarificationDraftComplete(draft) && !busy

  function handleSelectClient(nextClientId: string) {
    const cli = candidateClients.find((c) => c.client_id === nextClientId) ?? null
    const singleAgent = cli && cli.agents.length === 1 ? cli.agents[0].agent_id : ""
    setDraft((prev) => ({
      ...prev,
      clientId: nextClientId,
      agentId:
        request.fixed_agent_id?.trim()
        || (cli && cli.agents.some((a) => a.agent_id === prev.agentId) ? prev.agentId : singleAgent),
    }))
    setSubmitError(null)
  }

  async function handleConfirm() {
    if (!readyToSubmit) return
    setSubmitError(null)
    try {
      await onClarify(dispatch.dispatch_id, {
        clarification_id: request.clarification_id || null,
        action: draft.action,
        target_instance_id:
          draft.action === "select_instance" ? draft.targetInstanceId.trim() : null,
        client_id: draft.action === "create_instance" ? draft.clientId.trim() : null,
        agent_id: draft.action === "create_instance" ? draft.agentId.trim() : null,
        workspace_path: draft.action === "create_instance" ? draft.workspacePath.trim() : null,
        nickname:
          draft.action === "create_instance" && draft.nickname.trim()
            ? draft.nickname.trim()
            : null,
      })
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "提交路由确认失败，请重试")
    }
  }

  async function handleAuthorizeDecision(action: "approve_tool" | "reject_tool") {
    if (busy) return
    setSubmitError(null)
    try {
      await onClarify(dispatch.dispatch_id, {
        clarification_id: request.clarification_id || null,
        action,
        target_instance_id: authTarget?.instance_id ?? null,
        rejection_reason:
          action === "reject_tool" && rejectionReason.trim()
            ? rejectionReason.trim()
            : null,
      })
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "提交授权结果失败，请重试")
    }
  }

  const fixedClientObj = request.fixed_client_id
    ? candidateClients.find((c) => c.client_id === request.fixed_client_id) ?? null
    : null
  const fixedAgentObj =
    request.fixed_agent_id && selectedClient && !request.missing_fields.includes("agent_id")
      ? selectedClient.agents.find((a) => a.agent_id === request.fixed_agent_id) ?? null
      : null
  const productCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const cli of candidateClients) {
      const label = clientProductDisplayName(cli.client_type, cli.client_id)
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    return counts
  }, [candidateClients])
  const productOrdinals = useMemo(() => {
    const seen = new Map<string, number>()
    const out = new Map<string, number>()
    for (const cli of candidateClients) {
      const label = clientProductDisplayName(cli.client_type, cli.client_id)
      const next = (seen.get(label) ?? 0) + 1
      seen.set(label, next)
      out.set(cli.client_id, next)
    }
    return out
  }, [candidateClients])

  return (
    <div
      data-clarify-dispatch-id={dispatch.dispatch_id}
      className="flex w-full items-start gap-3"
    >
      <div className="mt-0.5 flex size-[30px] shrink-0 items-center justify-center rounded-[9px] border border-app-border bg-app-surface text-app-accent shadow-sm">
        {isToolAuth ? <ShieldCheck size={15} /> : <Compass size={15} />}
      </div>

      <div className="min-w-0 max-w-[82%] flex-1 rounded-2xl border border-app-border-strong/75 bg-app-surface px-4 py-3.5 text-sm text-app-primary shadow-card-soft">
        {/* 头部状态与操作 */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          {isToolAuth ? (
            <div className="flex min-w-0 items-center gap-1.5 text-app-secondary">
              <span className="text-[14px] font-semibold text-app-primary">工具执行授权</span>
              <span className="text-app-subtle">·</span>
              <span className="rounded bg-app-shell px-2 py-0.5 text-xs font-medium text-app-secondary">
                {authOpHeaderTag}
              </span>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-1.5 text-app-secondary">
              <span className="font-semibold text-app-primary">需要补齐路由目标</span>
              <span className="text-app-subtle">·</span>
              <span className="text-app-warning font-medium">等待确认后继续派发</span>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => onReedit(dispatch.dispatch_id)}
              title="撤回队列并回填原正文与附件到输入框重写"
              className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11.5px] font-medium text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Pencil size={12} />
              <span>回填重写</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onCancel(dispatch.dispatch_id)}
              title="取消该待发消息并释放后续队列"
              aria-label="取消待发消息"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-app-muted transition hover:bg-app-danger-surface hover:text-app-danger disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        {isToolAuth ? (
          <>
            <div className="mt-1 space-y-1 rounded-lg bg-app-shell px-3.5 py-2.5 text-[13px] leading-relaxed">
              <div className="flex flex-wrap gap-x-1.5">
                <span className="shrink-0 text-app-muted">操作类型：</span>
                <span className="font-semibold text-app-primary">{authOpDetailLabel}</span>
              </div>
              <div className="flex flex-wrap gap-x-1.5">
                <span className="shrink-0 text-app-muted">目标会话：</span>
                <span className="font-semibold text-app-primary">{authTargetTitle}</span>
              </div>
              <div className="flex flex-wrap gap-x-1.5">
                <span className="shrink-0 text-app-muted">任务内容：</span>
                <span className="text-app-primary">{authTaskSummary}</span>
              </div>
              <div className="flex flex-wrap gap-x-1.5">
                <span className="shrink-0 text-app-muted">工作目录：</span>
                <span className="break-all font-mono text-xs text-app-primary">{authWorkDir}</span>
              </div>
            </div>

            {submitError && (
              <div className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-app-danger-surface px-3 py-2 text-xs text-app-danger">
                <AlertCircle size={13.5} className="mt-0.5 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={rejectionReason}
                disabled={busy}
                onChange={(e) => {
                  setRejectionReason(e.target.value)
                  setSubmitError(null)
                }}
                aria-label="拒绝原因（选填）"
                placeholder="拒绝原因（选填）..."
                className={cn(
                  themeClassNames.form.input,
                  "h-8 min-w-[180px] flex-1 rounded-lg px-3 text-xs text-app-primary",
                )}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAuthorizeDecision("reject_tool")}
                className="inline-flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-app-border-strong bg-app-surface px-3.5 text-xs font-medium text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-45"
              >
                拒绝
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAuthorizeDecision("approve_tool")}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-app-accent px-4 text-xs font-medium text-white transition hover:bg-app-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busy && <Loader2 size={13} className="animate-spin" />}
                <span>同意</span>
              </button>
            </div>
          </>
        ) : (
          <>
        {/* 路由原因（单行简述） */}
        <p className="text-[13px] leading-relaxed text-app-primary">{request.reason}</p>

        {/* 原待发消息摘要区（无嵌套边框与阴影） */}
        {(dispatch.raw_content.trim() || dispatch.attachments.length > 0) && (
          <div className="mt-2.5 rounded-lg bg-app-shell px-3 py-2 text-xs text-app-secondary">
            {dispatch.raw_content.trim() && (
              <div className="line-clamp-3 whitespace-pre-wrap break-words leading-relaxed">
                <span className="font-medium text-app-muted">待派发消息：</span>
                <span className="text-app-primary">{dispatch.raw_content}</span>
              </div>
            )}
            {dispatch.attachments.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {dispatch.attachments.map((att, idx) => (
                  <span
                    key={`${att.attachment_id ?? att.url}-${idx}`}
                    className="inline-flex items-center gap-1 rounded bg-app-surface px-1.5 py-0.5 text-[11px] text-app-secondary"
                  >
                    {att.kind === "image" ? (
                      <img
                        src={appendRuntimeAccessToken(att.url)}
                        alt={att.name || "附件图片"}
                        className="size-4 shrink-0 rounded object-cover"
                      />
                    ) : att.kind === "pdf" ? (
                      <FileText size={11.5} className="shrink-0 text-app-accent" />
                    ) : (
                      <Paperclip size={11.5} className="shrink-0" />
                    )}
                    <span className="max-w-44 truncate">{att.name || "附件"}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 模式切换（同时存在候选已有会话且允许新建会话时展示） */}
        {hasBothModes && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-app-border/70 pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft((prev) => ({
                  ...prev,
                  action: "select_instance",
                  targetInstanceId:
                    prev.targetInstanceId || candidateInstances[0]?.instance_id || "",
                }))
                setSubmitError(null)
              }}
              className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition",
                draft.action === "select_instance"
                  ? "bg-app-selected text-app-accent"
                  : "bg-app-shell text-app-secondary hover:bg-app-surface-hover",
              )}
            >
              <span>发往已有会话</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft((prev) => ({ ...prev, action: "create_instance" }))
                setSubmitError(null)
              }}
              className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition",
                draft.action === "create_instance"
                  ? "bg-app-selected text-app-accent"
                  : "bg-app-shell text-app-secondary hover:bg-app-surface-hover",
              )}
            >
              <span>新建受管会话</span>
            </button>
          </div>
        )}

        {/* 模式 A：选择已有会话 */}
        {draft.action === "select_instance" && (
          <div className={cn("space-y-1.5", hasBothModes ? "mt-2.5" : "mt-3 border-t border-app-border/70 pt-3")}>
            <div className="text-[11.5px] font-medium text-app-muted">选择目标已有会话</div>
            {candidateInstances.map((inst) => {
              const selected = draft.targetInstanceId === inst.instance_id
              const product = clientProductDisplayName(inst.client_type, inst.client_id)
              const shortDir = shortWorkspaceName(inst.workspace_path)
              return (
                <button
                  key={inst.instance_id}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setDraft((prev) => ({ ...prev, targetInstanceId: inst.instance_id }))
                    setSubmitError(null)
                  }}
                  className={cn(
                    "flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition",
                    selected
                      ? "bg-app-selected text-app-primary"
                      : "bg-app-shell/75 text-app-primary hover:bg-app-surface-hover",
                  )}
                >
                  {selected ? (
                    <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-app-accent" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 rounded-full border border-app-border-strong bg-app-surface"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-app-primary">{inst.title}</span>
                      <span className="text-app-subtle">·</span>
                      <span className="text-app-secondary">{product}</span>
                      <span className="text-app-subtle">·</span>
                      <span className="text-app-secondary">{shortDir}</span>
                    </span>
                    {inst.task_summary && (
                      <span className="mt-0.5 block text-[11px] text-app-muted">
                        {inst.task_summary}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {/* 模式 B：补齐新建会话坐标 */}
        {draft.action === "create_instance" && (
          <div className={cn("space-y-3", hasBothModes ? "mt-2.5" : "mt-3 border-t border-app-border/70 pt-3")}>
            {/* 1. 客户端 */}
            <div>
              <div className="mb-1.5 text-[11.5px] font-medium text-app-muted">
                目标客户端
              </div>
              {fixedClientObj || (candidateClients.length === 1 && !request.missing_fields.includes("client_id")) ? (
                <div
                  title={(fixedClientObj ?? candidateClients[0]).client_id}
                  className="inline-flex items-center gap-2 rounded-lg bg-app-shell px-3 py-1.5 text-xs font-medium text-app-primary"
                >
                  <span>
                    {clientProductDisplayName(
                      (fixedClientObj ?? candidateClients[0]).client_type,
                      (fixedClientObj ?? candidateClients[0]).client_id,
                    )}
                  </span>
                  <span className="text-app-subtle">·</span>
                  <span className="text-[11px] font-normal text-app-muted">
                    {(fixedClientObj ?? candidateClients[0]).online === false ? "当前离线" : "在线就绪"}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {candidateClients.map((cli) => {
                    const selected = draft.clientId === cli.client_id
                    const baseLabel = clientProductDisplayName(cli.client_type, cli.client_id)
                    const hasDupProduct = (productCounts.get(baseLabel) ?? 0) > 1
                    const wsHint = cli.known_workspaces?.[0]
                      ? shortWorkspaceName(cli.known_workspaces[0])
                      : null
                    const productName = hasDupProduct
                      ? `${baseLabel} · ${wsHint || `#${productOrdinals.get(cli.client_id) ?? 1}`}`
                      : baseLabel
                    return (
                      <button
                        key={cli.client_id}
                        type="button"
                        disabled={busy}
                        title={cli.client_id}
                        onClick={() => handleSelectClient(cli.client_id)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition",
                          selected
                            ? "bg-app-selected text-app-primary"
                            : "bg-app-shell/75 text-app-primary hover:bg-app-surface-hover",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {selected ? (
                            <CheckCircle2 size={14} className="shrink-0 text-app-accent" />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="size-3.5 shrink-0 rounded-full border border-app-border-strong bg-app-surface"
                            />
                          )}
                          <span className="truncate font-medium">{productName}</span>
                        </span>
                        <span className="shrink-0 text-[11px] text-app-muted tabular-nums">
                          {cli.agents.length} Agent · {cli.online === false ? "离线" : "在线"}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* 2. Agent 定义 */}
            {selectedClient && (
              <div>
                <div className="mb-1.5 text-[11.5px] font-medium text-app-muted">
                  Agent 定义
                </div>
                {selectedClient.agents.length === 0 ? (
                  <div className="rounded-lg bg-app-danger-surface px-3 py-2 text-xs text-app-danger">
                    该客户端当前未暴露可用 Agent 定义，请等待同步或切换客户端。
                  </div>
                ) : fixedAgentObj || (selectedClient.agents.length === 1 && !request.missing_fields.includes("agent_id")) ? (
                  <div className="rounded-lg bg-app-shell px-3 py-1.5 text-xs text-app-primary">
                    <span className="font-medium">{(fixedAgentObj ?? selectedClient.agents[0]).name}</span>
                    {(fixedAgentObj ?? selectedClient.agents[0]).description && (
                      <span className="ml-2 text-[11px] text-app-muted">
                        {(fixedAgentObj ?? selectedClient.agents[0]).description}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {selectedClient.agents.map((agent) => {
                      const selected = draft.agentId === agent.agent_id
                      return (
                        <button
                          key={agent.agent_id}
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setDraft((prev) => ({ ...prev, agentId: agent.agent_id }))
                            setSubmitError(null)
                          }}
                          className={cn(
                            "flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition",
                            selected
                              ? "bg-app-selected text-app-primary"
                              : "bg-app-shell/75 text-app-primary hover:bg-app-surface-hover",
                          )}
                        >
                          {selected ? (
                            <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-app-accent" />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="mt-0.5 size-3.5 shrink-0 rounded-full border border-app-border-strong bg-app-surface"
                            />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium text-app-primary">{agent.name}</span>
                            {agent.description && (
                              <span className="mt-0.5 block text-[11px] text-app-muted">
                                {agent.description}
                              </span>
                            )}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 3. 项目工作目录 */}
            <div>
              <div className="mb-1.5 text-[11.5px] font-medium text-app-muted">
                项目工作目录
              </div>
              {workspaceOptions.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {workspaceOptions.map((ws) => {
                    const selected = draft.workspacePath.trim() === ws
                    return (
                      <button
                        key={ws}
                        type="button"
                        disabled={busy}
                        title={ws}
                        onClick={() => {
                          setDraft((prev) => ({ ...prev, workspacePath: ws }))
                          setSubmitError(null)
                        }}
                        className={cn(
                          "inline-flex max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition",
                          selected
                            ? "bg-app-selected font-medium text-app-accent"
                            : "bg-app-shell text-app-secondary hover:bg-app-surface-hover hover:text-app-primary",
                        )}
                      >
                        <FolderOpen size={12} className="shrink-0" />
                        <span className="truncate font-mono text-[11.5px]">{ws}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              {(request.allow_custom_workspace || workspaceOptions.length === 0 || !request.fixed_workspace_path) && (
                <input
                  type="text"
                  value={draft.workspacePath}
                  disabled={busy}
                  onChange={(e) => {
                    const val = e.target.value
                    setDraft((prev) => ({ ...prev, workspacePath: val }))
                    setSubmitError(null)
                  }}
                  placeholder="输入目标机器上的项目绝对路径，例如 G:\project\agent"
                  className={cn(
                    themeClassNames.form.input,
                    "w-full rounded-lg px-3 py-1.5 font-mono text-xs text-app-primary",
                  )}
                />
              )}
            </div>
          </div>
        )}

        {submitError && (
          <div className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-app-danger-surface px-3 py-2 text-xs text-app-danger">
            <AlertCircle size={13.5} className="mt-0.5 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* 底部操作栏 */}
        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={!readyToSubmit}
            onClick={() => void handleConfirm()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-app-accent px-4 text-xs font-medium text-white transition hover:bg-app-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy && <Loader2 size={13} className="animate-spin" />}
            <span>{busy ? "正在继续路由…" : "确认并继续路由"}</span>
          </button>
        </div>
          </>
        )}
      </div>
    </div>
  )
}
