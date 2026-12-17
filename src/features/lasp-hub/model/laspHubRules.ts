import type {
  ClientProjectGroup,
  ClientTreeNode,
  HubGroupMessage,
  HubInteractionAnswerPayload,
  HubInteractionQuestion,
  HubInteractionResolution,
  HubPendingDispatch,
  HubRoutingClarificationCandidateClient,
  HubRoutingClarificationRequest,
  HubSystemErrorNotice,
  LaspInstanceState,
  ManagedLaspInstance,
  RegisteredLaspClient,
} from "./laspHubTypes"

const LEADING_CMD_RE = /^[@/]([^\s]*)$/
const LEADING_CMD_WITH_BODY_RE = /^[@/]([^\s]+)(?:\s+([\s\S]*))?$/

const CLIENT_PRODUCT_LABELS: Record<string, string> = {
  antigravity: "Antigravity",
  "ant-lacp": "Antigravity",
  "spread-ai": "Spread AI",
  "claude-code": "Claude Code",
  claude_code: "Claude Code",
  codex: "Codex",
}

export function clientProductDisplayName(
  clientType: string | null | undefined,
  clientId?: string | null,
): string {
  const normalizedType = (clientType ?? "").trim().toLowerCase()
  if (normalizedType && CLIENT_PRODUCT_LABELS[normalizedType]) {
    return CLIENT_PRODUCT_LABELS[normalizedType]
  }
  if (normalizedType) {
    return normalizedType
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  }
  const cleanId = (clientId ?? "").trim()
  if (cleanId) {
    const withoutHash = cleanId.replace(/-[0-9a-f]{6,}$/i, "").toLowerCase()
    if (CLIENT_PRODUCT_LABELS[withoutHash]) {
      return CLIENT_PRODUCT_LABELS[withoutHash]
    }
  }
  return "受管客户端"
}

export function shortWorkspaceName(workspacePath: string | null | undefined): string {
  const raw = (workspacePath ?? "").trim().replace(/[\\/]+$/, "")
  if (!raw) return "未绑定目录"
  const parts = raw.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] || raw
}

export function instanceDisplayName(
  instance: Pick<ManagedLaspInstance, "nickname" | "agent_name" | "instance_id">,
): string {
  const label = (instance.nickname ?? "").trim() || (instance.agent_name ?? "").trim()
  return label || instance.instance_id
}

export function instanceShortTag(instanceId: string | null | undefined): string {
  const clean = (instanceId ?? "").trim()
  if (!clean) return ""
  return clean.length > 10 ? clean.slice(-6) : clean
}

export function instanceMentionToken(
  instance: Pick<ManagedLaspInstance, "nickname" | "agent_name" | "instance_id">,
): string {
  const nick = (instance.nickname ?? "").trim()
  if (nick && !/\s/.test(nick)) return nick
  return instance.instance_id
}

/**
 * 仅在输入最开头存在未封闭的 `@<前缀>` 或 `/<前缀>`（尚无空格切入正文）时提取候选过滤词，
 * 用以弹出会话直发选择浮层；正文中间的 `@` 或 `/` 永不触发浮层。
 */
export function extractLeadingAtQuery(rawText: string): string | null {
  const ltrimmed = rawText.trimStart()
  if (!ltrimmed.startsWith("@") && !ltrimmed.startsWith("/")) return null
  if (/\s/.test(ltrimmed)) return null
  const match = LEADING_CMD_RE.exec(ltrimmed)
  return match ? match[1] : null
}

export function filterAtMentionCandidates(
  query: string,
  instances: readonly ManagedLaspInstance[],
): ManagedLaspInstance[] {
  const q = query.trim().toLowerCase()
  return instances
    .filter((inst) => !inst.deleted)
    .filter((inst) => {
      if (!q) return true
      return (
        inst.instance_id.toLowerCase().includes(q)
        || (inst.nickname ?? "").toLowerCase().includes(q)
        || inst.agent_name.toLowerCase().includes(q)
        || shortWorkspaceName(inst.workspace_path).toLowerCase().includes(q)
        || clientProductDisplayName(inst.client_type, inst.client_id).toLowerCase().includes(q)
        || inst.client_id.toLowerCase().includes(q)
      )
    })
}

export type ResolvedComposerDispatch =
  | { mode: "direct"; targetInstanceId: string; body: string }
  | { mode: "router"; targetInstanceId: null; body: string }
  | { mode: "invalid_at"; error: string }

/**
 * 最开头 `@` / `/` 二分路由判定：
 * - 已锁定目标 `pinnedInstanceId` 或最开头 `@<token> 正文` / `/<token> 正文` 命中唯一未删除实例 -> `direct`（剥离前缀，不触发管家）。
 * - 正文中间包含 `@` / `/` 但非最开头 -> `router`（原样交由路由管家）。
 * - 显式以 `@` 或 `/` 开头但未匹配有效实例 -> `invalid_at`。
 */
export function resolveLeadingAtCommand(
  rawText: string,
  instances: readonly ManagedLaspInstance[],
  pinnedInstanceId: string | null = null,
): ResolvedComposerDispatch {
  const active = instances.filter((item) => !item.deleted)
  if (pinnedInstanceId) {
    const pinned = active.find((item) => item.instance_id === pinnedInstanceId)
    if (!pinned) {
      return { mode: "invalid_at", error: `目标受管实例不存在或已删除: ${pinnedInstanceId}` }
    }
    const stripped = rawText.trimStart()
    const match = LEADING_CMD_WITH_BODY_RE.exec(stripped)
    if (match) {
      const token = match[1].trim()
      if (
        token === pinned.instance_id
        || token === (pinned.nickname ?? "").trim()
        || token === pinned.agent_name.trim()
      ) {
        return {
          mode: "direct",
          targetInstanceId: pinned.instance_id,
          body: (match[2] ?? "").trimStart(),
        }
      }
    }
    return { mode: "direct", targetInstanceId: pinned.instance_id, body: rawText.trim() }
  }

  const stripped = rawText.trimStart()
  if (!stripped.startsWith("@") && !stripped.startsWith("/")) {
    return { mode: "router", targetInstanceId: null, body: rawText }
  }
  const match = LEADING_CMD_WITH_BODY_RE.exec(stripped)
  if (!match) {
    return { mode: "invalid_at", error: "请输入有效的直发目标名称后再发送。" }
  }
  const token = match[1].trim()
  const body = (match[2] ?? "").trimStart()
  const byId = active.find((item) => item.instance_id === token)
  if (byId) {
    return { mode: "direct", targetInstanceId: byId.instance_id, body }
  }
  const byNick = active.filter((item) => (item.nickname ?? "").trim() === token)
  if (byNick.length === 1) {
    return { mode: "direct", targetInstanceId: byNick[0].instance_id, body }
  }
  if (byNick.length > 1) {
    return { mode: "invalid_at", error: `\`${token}\` 匹配到多个同名受管实例，请从候选项中精确选择。` }
  }
  const byName = active.filter(
    (item) => item.agent_name.trim() === token || item.instance_id.startsWith(token),
  )
  if (byName.length === 1) {
    return { mode: "direct", targetInstanceId: byName[0].instance_id, body }
  }
  return { mode: "invalid_at", error: `未找到与 \`${token}\` 匹配的受管会话实例。` }
}

export function buildClientProjectInstanceTree(
  clients: readonly RegisteredLaspClient[],
  instances: readonly ManagedLaspInstance[],
): ClientTreeNode[] {
  const clientMap = new Map<string, RegisteredLaspClient>()
  for (const c of clients) {
    clientMap.set(c.client_id, c)
  }
  for (const inst of instances) {
    if (!inst.deleted && !clientMap.has(inst.client_id)) {
      clientMap.set(inst.client_id, {
        client_id: inst.client_id,
        client_type: inst.client_type,
        capabilities: {},
        agents: [],
        online: false,
      })
    }
  }

  const instancesByClient = new Map<string, ManagedLaspInstance[]>()
  for (const inst of instances) {
    if (inst.deleted) continue
    const list = instancesByClient.get(inst.client_id)
    if (list) list.push(inst)
    else instancesByClient.set(inst.client_id, [inst])
  }

  const nodes: ClientTreeNode[] = [...clientMap.values()]
    .sort((a, b) => Number(b.online) - Number(a.online) || a.client_id.localeCompare(b.client_id))
    .map((client) => {
      const clientInsts = instancesByClient.get(client.client_id) ?? []
      const projMap = new Map<string, ManagedLaspInstance[]>()
      for (const inst of clientInsts) {
        const key = inst.workspace_path || ""
        const group = projMap.get(key)
        if (group) group.push(inst)
        else projMap.set(key, [inst])
      }
      const projects: ClientProjectGroup[] = [...projMap.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([workspace_path, groupInsts]) => ({
          workspace_path,
          short_name: shortWorkspaceName(workspace_path),
          instances: [...groupInsts].sort((a, b) =>
            instanceDisplayName(a).localeCompare(instanceDisplayName(b)),
          ),
        }))
      return { client, projects }
    })

  return nodes
}

export type InstanceAction = "mention" | "interrupt" | "reset" | "delete"

export function getInstanceActionAvailability(
  client: RegisteredLaspClient | undefined,
  instance: ManagedLaspInstance,
) {
  const online = !instance.deleted && client?.client_id === instance.client_id && client.online === true
  const busy = instance.state === "executing" || instance.state === "waiting_interaction"
  return { busy, mention: online, interrupt: online && busy, reset: online, delete: !instance.deleted }
}

export function formatInstanceStateLabel(state: LaspInstanceState): {
  label: string
  tone: "slate" | "blue" | "green" | "amber" | "red"
} {
  switch (state) {
    case "executing":
      return { label: "执行中", tone: "blue" }
    case "waiting_interaction":
      return { label: "待响应", tone: "amber" }
    case "waiting_input":
      return { label: "待命", tone: "green" }
    case "idle_empty":
      return { label: "空白", tone: "slate" }
    case "disconnected":
    default:
      return { label: "离线", tone: "red" }
  }
}

export function filterMessagesByInstance(
  messages: readonly HubGroupMessage[],
  filterInstanceId: string | null,
): HubGroupMessage[] {
  if (!filterInstanceId) return [...messages]
  return messages.filter(
    (m) => m.instance_id === filterInstanceId || m.target_instance_id === filterInstanceId,
  )
}

export function sortDispatchesFifo(
  dispatches: readonly HubPendingDispatch[],
): HubPendingDispatch[] {
  return [...dispatches].sort(
    (a, b) =>
      a.seq_no - b.seq_no
      || a.sub_index - b.sub_index
      || a.dispatch_id.localeCompare(b.dispatch_id),
  )
}

/**
 * 严格互斥三区投影：
 * - `clarifying`: 正在等待用户结构化补齐路由信息的 `waiting_clarification` 条目（全局串行头项）；
 * - `waiting`: 尚未进入路由的 `queued` 排队项（渲染在贴合输入框上方的待发送队列）；
 * - `outbound`: 已进入路由或 `@` 直发且尚未最终 `inject_ack` 入流的全部项
 *   （`routing` / `queued_send` / `sending` / `send_failed` / `routing_failed`），
 *   按顺序呈现于右侧悬浮气泡列表，确保任意未送达项绝不丢失；
 *   当启用单实例筛选 (`filterInstanceId !== null`) 时，仅保留「未绑定目标的全局项 + 绑定到当前实例的项」。
 */
export function partitionDispatchesForUi(
  dispatches: readonly HubPendingDispatch[],
  filterInstanceId: string | null = null,
): {
  clarifying: HubPendingDispatch[]
  outbound: HubPendingDispatch[]
  waiting: HubPendingDispatch[]
} {
  const ordered = sortDispatchesFifo(dispatches)
  const clarifying: HubPendingDispatch[] = []
  const outbound: HubPendingDispatch[] = []
  const waiting: HubPendingDispatch[] = []
  for (const item of ordered) {
    if (item.state === "queued") {
      waiting.push(item)
    } else if (item.state === "waiting_clarification") {
      if (!filterInstanceId || !item.target_instance_id || item.target_instance_id === filterInstanceId) {
        clarifying.push(item)
      }
    } else if (
      !filterInstanceId
      || !item.target_instance_id
      || item.target_instance_id === filterInstanceId
    ) {
      outbound.push(item)
    }
  }
  return { clarifying, outbound, waiting }
}

export type ClarificationDraft = {
  action: "select_instance" | "create_instance"
  targetInstanceId: string
  clientId: string
  agentId: string
  workspacePath: string
  nickname: string
}

export function resolveClarificationClients(
  request: HubRoutingClarificationRequest,
  liveClients: readonly RegisteredLaspClient[],
): HubRoutingClarificationCandidateClient[] {
  const liveById = new Map(liveClients.map((c) => [c.client_id, c]))
  const base = request.candidate_clients.length > 0
    ? request.candidate_clients
    : liveClients
        .filter((c) => c.capabilities?.can_create)
        .map((c) => ({
          client_id: c.client_id,
          client_type: c.client_type,
          online: c.online,
          agents: c.agents,
          known_workspaces: [],
        }))

  return base.map((item) => {
    const live = liveById.get(item.client_id)
    if (!live) return item
    return {
      ...item,
      client_type: live.client_type || item.client_type,
      online: live.online,
      agents: item.agents.length > 0 ? item.agents : live.agents,
    }
  })
}

export function buildInitialClarificationDraft(
  request: HubRoutingClarificationRequest,
  liveClients: readonly RegisteredLaspClient[],
): ClarificationDraft {
  const candidates = resolveClarificationClients(request, liveClients)
  const hasInstanceCandidates = request.candidate_instances.length > 0
  const needsCreation = request.missing_fields.some(
    (f) => f === "client_id" || f === "agent_id" || f === "workspace_path",
  )
  const defaultAction: "select_instance" | "create_instance" =
    !hasInstanceCandidates || needsCreation
      ? (request.allow_new_instance || candidates.length > 0 ? "create_instance" : "select_instance")
      : "select_instance"

  const initialClientId =
    (request.fixed_client_id ?? "").trim()
    || (!request.missing_fields.includes("client_id") && candidates.length === 1
      ? candidates[0].client_id
      : "")
    || (candidates.length === 1 ? candidates[0].client_id : "")

  const selectedClient = candidates.find((c) => c.client_id === initialClientId) ?? null
  const initialAgentId =
    (request.fixed_agent_id ?? "").trim()
    || (selectedClient && selectedClient.agents.length === 1 ? selectedClient.agents[0].agent_id : "")

  const initialWs =
    (request.fixed_workspace_path ?? "").trim()
    || (request.workspace_suggestions.length === 1 && !request.allow_custom_workspace
      ? request.workspace_suggestions[0]
      : "")

  return {
    action: defaultAction,
    targetInstanceId:
      request.candidate_instances.length === 1 && defaultAction === "select_instance"
        ? request.candidate_instances[0].instance_id
        : "",
    clientId: initialClientId,
    agentId: initialAgentId,
    workspacePath: initialWs,
    nickname: (request.proposed_nickname ?? "").trim(),
  }
}

export function collectWorkspaceOptionsForClient(
  request: HubRoutingClarificationRequest,
  client: HubRoutingClarificationCandidateClient | null,
  liveInstances: readonly ManagedLaspInstance[],
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (raw: string | null | undefined) => {
    const clean = (raw ?? "").trim()
    if (clean && !seen.has(clean)) {
      seen.add(clean)
      out.push(clean)
    }
  }
  for (const ws of request.workspace_suggestions) add(ws)
  if (client) {
    for (const ws of client.known_workspaces ?? []) add(ws)
    for (const inst of liveInstances) {
      if (!inst.deleted && inst.client_id === client.client_id) {
        add(inst.workspace_path)
      }
    }
  }
  return out
}

export function isClarificationDraftComplete(draft: ClarificationDraft): boolean {
  if (draft.action === "select_instance") {
    return Boolean(draft.targetInstanceId.trim())
  }
  return Boolean(
    draft.clientId.trim()
    && draft.agentId.trim()
    && draft.workspacePath.trim(),
  )
}

export function normalizeHubTextFormat(
  rawFormat: unknown,
  role?: string | null,
): "html" | "markdown" | "plain_text" {
  const fallback = role === "user" ? "plain_text" : "markdown"
  if (typeof rawFormat !== "string") return fallback
  const cleaned = rawFormat.trim().toLowerCase()
  if (!cleaned) return fallback
  if (cleaned === "html" || cleaned === "htm") return "html"
  if (cleaned === "plain_text" || cleaned === "plaintext" || cleaned === "plain" || cleaned === "txt" || cleaned === "text") {
    return "plain_text"
  }
  if (cleaned === "markdown" || cleaned === "md") return "markdown"
  return fallback
}

export function formatDispatchTargetSummary(
  dispatch: Pick<
    HubPendingDispatch,
    | "target_instance_id"
    | "target_client_id"
    | "target_client_type"
    | "target_workspace_path"
    | "target_nickname"
    | "target_agent_name"
  >,
): string | null {
  if (!dispatch.target_instance_id) return null
  const product = clientProductDisplayName(dispatch.target_client_type, dispatch.target_client_id)
  const shortDir = dispatch.target_workspace_path ? shortWorkspaceName(dispatch.target_workspace_path) : ""
  const session =
    (dispatch.target_nickname ?? "").trim()
    || (dispatch.target_agent_name ?? "").trim()
    || instanceShortTag(dispatch.target_instance_id)
  return [product, shortDir, session].filter(Boolean).join(" · ")
}

export function filterSystemErrorsByInstance(
  errors: readonly HubSystemErrorNotice[],
  filterInstanceId: string | null,
): HubSystemErrorNotice[] {
  if (!filterInstanceId) return [...errors]
  return errors.filter((e) => e.target_instance_id === filterInstanceId)
}

export function formatBytes(bytes: number | null | undefined): string {
  const n = Number(bytes ?? 0)
  if (!Number.isFinite(n) || n <= 0) return "0 B"
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export function buildInteractionKey(
  instanceId: string,
  epoch: number | null | undefined,
  interactionId: string,
): string {
  return `${instanceId}:${epoch ?? 1}:${interactionId}`
}

export function resolveInteractionQuestions(message: HubGroupMessage): HubInteractionQuestion[] {
  const existing = message.interaction_questions
  if (Array.isArray(existing) && existing.length > 0) {
    return existing.map((q, idx) => ({
      question_id: (q.question_id || `q${idx + 1}`).trim() || `q${idx + 1}`,
      prompt: q.prompt ?? "",
      text_format: normalizeHubTextFormat(q.text_format ?? message.text_format, "interaction"),
      is_multi_select: Boolean(q.is_multi_select),
      allow_write_in: typeof q.allow_write_in === "boolean"
        ? q.allow_write_in
        : message.interaction_subtype !== "approval",
      allow_skip: typeof q.allow_skip === "boolean" ? q.allow_skip : null,
      write_in_placeholder: q.write_in_placeholder ?? null,
      options: (q.options ?? []).map((opt, oIdx) => ({
        option_id: (opt.option_id || String(oIdx + 1)).trim() || String(oIdx + 1),
        label: (opt.label || opt.option_id || String(oIdx + 1)).trim(),
        description: opt.description ?? null,
      })),
    }))
  }
  const fallbackOptions = (message.interaction_options ?? [])
    .map((label) => label.trim())
    .filter(Boolean)
    .map((label, idx) => ({
      option_id: String(idx + 1),
      label,
      description: null,
    }))
  return [
    {
      question_id: "q1",
      prompt: message.content ?? "",
      text_format: normalizeHubTextFormat(message.text_format, "interaction"),
      is_multi_select: false,
      allow_write_in: message.interaction_subtype !== "approval",
      allow_skip: null,
      write_in_placeholder: null,
      options: fallbackOptions,
    },
  ]
}

export function effectiveQuestionAllowSkip(
  question: Pick<HubInteractionQuestion, "allow_skip">,
  requestAllowSkip: boolean | undefined,
): boolean {
  if (typeof question.allow_skip === "boolean") {
    return question.allow_skip
  }
  return requestAllowSkip === true
}

export function buildInitialInteractionDraft(
  questions: readonly HubInteractionQuestion[],
): HubInteractionAnswerPayload[] {
  return questions.map((q) => ({
    question_id: q.question_id,
    selected_option_ids: [],
    write_in_text: null,
    skipped: false,
  }))
}

function updateQuestionDraft(
  questions: readonly HubInteractionQuestion[],
  drafts: readonly HubInteractionAnswerPayload[],
  questionId: string,
  updater: (current: HubInteractionAnswerPayload, question: HubInteractionQuestion) => HubInteractionAnswerPayload,
): HubInteractionAnswerPayload[] {
  const draftMap = new Map(drafts.map((d) => [d.question_id, d]))
  return questions.map((q) => {
    const current = draftMap.get(q.question_id) ?? {
      question_id: q.question_id,
      selected_option_ids: [],
      write_in_text: null,
      skipped: false,
    }
    if (q.question_id !== questionId) return current
    return updater(current, q)
  })
}

export function applyOptionSelectionChange(
  questions: readonly HubInteractionQuestion[],
  drafts: readonly HubInteractionAnswerPayload[],
  questionId: string,
  optionId: string,
): HubInteractionAnswerPayload[] {
  return updateQuestionDraft(questions, drafts, questionId, (current, q) => {
    if (!q.is_multi_select) {
      // 单选模式下选预设会自动互斥清空自定义输入与跳过标志
      return {
        question_id: q.question_id,
        selected_option_ids: [optionId],
        write_in_text: null,
        skipped: false,
      }
    }
    const exists = current.selected_option_ids.includes(optionId)
    const nextIds = exists
      ? current.selected_option_ids.filter((id) => id !== optionId)
      : [...current.selected_option_ids, optionId]
    return {
      question_id: q.question_id,
      selected_option_ids: nextIds,
      write_in_text: current.write_in_text,
      skipped: false,
    }
  })
}

export function applyWriteInTextChange(
  questions: readonly HubInteractionQuestion[],
  drafts: readonly HubInteractionAnswerPayload[],
  questionId: string,
  nextText: string,
): HubInteractionAnswerPayload[] {
  return updateQuestionDraft(questions, drafts, questionId, (current, q) => {
    if (!q.allow_write_in) return current
    const hasNonBlank = nextText.trim().length > 0
    if (!q.is_multi_select) {
      // 单选模式下填写非空自定义内容自动取消上方预设选中
      return {
        question_id: q.question_id,
        selected_option_ids: hasNonBlank ? [] : current.selected_option_ids,
        write_in_text: nextText || null,
        skipped: false,
      }
    }
    return {
      question_id: q.question_id,
      selected_option_ids: current.selected_option_ids,
      write_in_text: nextText || null,
      skipped: false,
    }
  })
}

export function toggleQuestionSkip(
  questions: readonly HubInteractionQuestion[],
  drafts: readonly HubInteractionAnswerPayload[],
  questionId: string,
  requestAllowSkip: boolean | undefined,
): HubInteractionAnswerPayload[] {
  return updateQuestionDraft(questions, drafts, questionId, (current, q) => {
    if (!effectiveQuestionAllowSkip(q, requestAllowSkip)) {
      return current
    }
    const nextSkipped = !current.skipped
    return nextSkipped
      ? {
          question_id: q.question_id,
          selected_option_ids: [],
          write_in_text: null,
          skipped: true,
        }
      : {
          question_id: q.question_id,
          selected_option_ids: [],
          write_in_text: null,
          skipped: false,
        }
  })
}

export function evaluateInteractionSubmissionReadiness(
  questions: readonly HubInteractionQuestion[],
  requestAllowSkip: boolean | undefined,
  drafts: readonly HubInteractionAnswerPayload[],
): {
  ready: boolean
  completedCount: number
  totalCount: number
  cleanAnswers: HubInteractionAnswerPayload[]
} {
  const totalCount = questions.length
  if (totalCount === 0) {
    return { ready: false, completedCount: 0, totalCount: 0, cleanAnswers: [] }
  }
  const draftMap = new Map(drafts.map((d) => [d.question_id, d]))
  let completedCount = 0
  const cleanAnswers: HubInteractionAnswerPayload[] = []

  for (const q of questions) {
    const raw = draftMap.get(q.question_id) ?? {
      question_id: q.question_id,
      selected_option_ids: [],
      write_in_text: null,
      skipped: false,
    }
    const effSkip = effectiveQuestionAllowSkip(q, requestAllowSkip)
    const isSkipped = Boolean(raw.skipped) && effSkip
    const selected = raw.selected_option_ids.filter(Boolean)
    const cleanWriteIn =
      q.allow_write_in && typeof raw.write_in_text === "string" && raw.write_in_text.trim().length > 0
        ? raw.write_in_text.trim()
        : null

    if (isSkipped) {
      completedCount += 1
      cleanAnswers.push({
        question_id: q.question_id,
        selected_option_ids: [],
        write_in_text: null,
        skipped: true,
      })
      continue
    }

    const validSingle =
      q.is_multi_select || !(selected.length > 0 && cleanWriteIn !== null)
    const hasAnswer = selected.length > 0 || cleanWriteIn !== null
    if (hasAnswer && validSingle) {
      completedCount += 1
    }
    cleanAnswers.push({
      question_id: q.question_id,
      selected_option_ids: !q.is_multi_select && cleanWriteIn !== null ? [] : selected,
      write_in_text: cleanWriteIn,
      skipped: false,
    })
  }

  return {
    ready: completedCount === totalCount,
    completedCount,
    totalCount,
    cleanAnswers,
  }
}

export function describeInteractionResolution(
  resolution: HubInteractionResolution | null | undefined,
  resolvedSummary: string | null | undefined,
  expired = false,
): {
  statusLabel: string
  statusTone: "success" | "muted"
  summaryText: string
} {
  const summary = (resolvedSummary ?? "").trim()
  if (resolution === "expired" || (!resolution && expired)) {
    return {
      statusLabel: "已超时作废",
      statusTone: "muted",
      summaryText: summary || "已超过等待时限，本次询问已作废，未提交任何回答",
    }
  }
  if (resolution === "skipped") {
    return {
      statusLabel: "已跳过",
      statusTone: "muted",
      summaryText: summary || "已跳过该询问，会话已继续执行",
    }
  }
  if (resolution === "external") {
    return {
      statusLabel: "已在原端处理",
      statusTone: "muted",
      summaryText: summary || "该询问已在原端窗口完成处理，已自动锁定为只读状态。",
    }
  }
  return {
    statusLabel: "已提交作答",
    statusTone: "success",
    summaryText: summary ? (summary.startsWith("已提交") ? summary : `已提交：${summary}`) : "已提交作答",
  }
}

export function shouldShowSettledInteractionSummary(
  resolution: HubInteractionResolution | null | undefined,
  questions: readonly HubInteractionQuestion[],
  answers: readonly HubInteractionAnswerPayload[] | null | undefined,
  resolvedSummary: string | null | undefined,
  expired = false,
): boolean {
  if (resolution === "expired" || (!resolution && expired)) {
    return true
  }
  if (resolution === "skipped" || resolution === "external") {
    return true
  }
  const answerMap = new Map((answers ?? []).map((a) => [a.question_id, a]))
  const hasInlineSubmittedAnswer = questions.some((q) => {
    const ans = answerMap.get(q.question_id)
    if (!ans) return false
    if (ans.skipped) return true
    if (Boolean(ans.write_in_text?.trim())) return true
    return q.options.some((opt) => ans.selected_option_ids.includes(opt.option_id))
  })
  if (hasInlineSubmittedAnswer) {
    return false
  }
  return Boolean((resolvedSummary ?? "").trim())
}

export function computeInteractionDeadlineMs(
  message: Pick<
    HubGroupMessage,
    "interaction_timeout_seconds" | "interaction_expires_at" | "created_at"
  >,
): number | null {
  const timeout = message.interaction_timeout_seconds
  if (timeout === -1) return null
  if (typeof timeout === "number" && timeout < 1) return null
  if (typeof message.interaction_expires_at === "string" && message.interaction_expires_at.trim()) {
    const parsed = Date.parse(message.interaction_expires_at)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }
  if (typeof timeout === "number" && Number.isInteger(timeout) && timeout >= 1) {
    const baseMs = Date.parse(message.created_at)
    if (Number.isFinite(baseMs)) {
      return baseMs + timeout * 1000
    }
  }
  return null
}

export function isInteractionTimedOut(
  message: Pick<
    HubGroupMessage,
    | "interaction_resolved"
    | "interaction_resolution"
    | "interaction_timeout_seconds"
    | "interaction_expires_at"
    | "created_at"
  >,
  nowMs = Date.now(),
): boolean {
  if (message.interaction_resolved) {
    return message.interaction_resolution === "expired"
  }
  const deadlineMs = computeInteractionDeadlineMs(message)
  return deadlineMs !== null && nowMs >= deadlineMs
}

export function formatCountdownDuration(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

export type TimelineRenderItem =
  | { kind: "message"; sortKey: string; message: HubGroupMessage }
  | { kind: "error"; sortKey: string; error: HubSystemErrorNotice }

/** O(1) 确定性估算单条 Hub 消息的驻留内存字节开销，用于条数+字节双预算防线。 */
export function estimateHubMessageBytes(message: HubGroupMessage): number {
  let bytes = 256
  if (message.content) bytes += message.content.length * 2
  if (message.routing_summary) bytes += message.routing_summary.length * 2
  if (message.interaction_resolved_summary) bytes += message.interaction_resolved_summary.length * 2
  if (Array.isArray(message.attachments)) {
    for (const att of message.attachments) {
      bytes += 96
      if (att.url) bytes += att.url.length * 2
      if (att.name) bytes += att.name.length * 2
    }
  }
  if (Array.isArray(message.interaction_options)) {
    for (const opt of message.interaction_options) {
      bytes += 16 + opt.length * 2
    }
  }
  if (Array.isArray(message.interaction_questions)) {
    for (const q of message.interaction_questions) {
      bytes += 64 + (q.prompt?.length ?? 0) * 2
      for (const opt of q.options ?? []) {
        bytes += 48 + (opt.label?.length ?? 0) * 2 + (opt.description?.length ?? 0) * 2
      }
    }
  }
  if (Array.isArray(message.interaction_answers)) {
    for (const ans of message.interaction_answers) {
      bytes += 48 + (ans.write_in_text?.length ?? 0) * 2
    }
  }
  return bytes
}

export function compareHubMessages(a: HubGroupMessage, b: HubGroupMessage): number {
  if (
    typeof a.order_ns === "number"
    && Number.isFinite(a.order_ns)
    && typeof b.order_ns === "number"
    && Number.isFinite(b.order_ns)
    && a.order_ns !== b.order_ns
  ) {
    return a.order_ns - b.order_ns
  }
  const cmp = (a.created_at || "").localeCompare(b.created_at || "")
  if (cmp !== 0) return cmp
  return a.entry_id.localeCompare(b.entry_id)
}

/** O(M + E) 递增有序归并：假定 messages 已按时间有序，仅对最多 40 条系统错误排序并双指针归并。 */
export function mergeTimelineItemsOrdered(
  messages: readonly HubGroupMessage[],
  errors: readonly HubSystemErrorNotice[],
): TimelineRenderItem[] {
  if (errors.length === 0) {
    return messages.map((message) => ({
      kind: "message" as const,
      sortKey: message.created_at || "",
      message,
    }))
  }
  const sortedErrors = [...errors]
    .map((error) => ({
      kind: "error" as const,
      sortKey: error.created_at || "",
      error,
    }))
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey))

  const merged: TimelineRenderItem[] = []
  let mi = 0
  let ei = 0
  while (mi < messages.length && ei < sortedErrors.length) {
    const msg = messages[mi]
    const msgSortKey = msg.created_at || ""
    const errItem = sortedErrors[ei]
    if (msgSortKey.localeCompare(errItem.sortKey) <= 0) {
      merged.push({ kind: "message", sortKey: msgSortKey, message: msg })
      mi += 1
    } else {
      merged.push(errItem)
      ei += 1
    }
  }
  while (mi < messages.length) {
    const msg = messages[mi++]
    merged.push({ kind: "message", sortKey: msg.created_at || "", message: msg })
  }
  while (ei < sortedErrors.length) {
    merged.push(sortedErrors[ei++])
  }
  return merged
}

function timelineItemKey(item: TimelineRenderItem): string {
  return item.kind === "message" ? item.message.entry_id : item.error.error_id
}

export function resolveNextTimelineFirstItemIndex(
  previousFirstItemIndex: number,
  previousItems: readonly TimelineRenderItem[],
  nextItems: readonly TimelineRenderItem[],
  isScopeSwitch: boolean,
  initialIndex: number,
): number {
  if (isScopeSwitch || nextItems.length === 0) {
    return initialIndex
  }
  if (previousItems.length === 0) {
    return previousFirstItemIndex
  }
  const prevFirstKey = timelineItemKey(previousItems[0])
  const nextFirstKey = timelineItemKey(nextItems[0])
  if (prevFirstKey === nextFirstKey) {
    return previousFirstItemIndex
  }
  const prependedCount = nextItems.findIndex((item) => timelineItemKey(item) === prevFirstKey)
  if (prependedCount > 0) {
    return Math.max(1, previousFirstItemIndex - prependedCount)
  }
  const evictedCount = previousItems.findIndex((item) => timelineItemKey(item) === nextFirstKey)
  if (evictedCount > 0) {
    return previousFirstItemIndex + evictedCount
  }
  return previousFirstItemIndex
}

export type IncomingComposerFileMeta = {
  name: string
  type: string
  size: number
}

export type ClassifiedIncomingComposerFiles = {
  uploadableIndices: number[]
  pathFallbackIndices: number[]
  quotaExceededIndices: number[]
  unsupportedIndices: number[]
  fallbackReason: "unsupported_or_oversized" | null
}

const SUPPORTED_IMAGE_MIME_RE = /^image\/(?:png|jpeg|jpg|webp)$/i
const SUPPORTED_IMAGE_EXT_RE = /\.(?:png|jpe?g|webp)$/i

function isSupportedHubAttachmentFile(file: IncomingComposerFileMeta): boolean {
  const mime = (file.type || "").split(";")[0].trim().toLowerCase()
  const lowerName = (file.name || "").trim().toLowerCase()
  if (mime === "application/pdf" || (!mime && lowerName.endsWith(".pdf"))) {
    return true
  }
  if (SUPPORTED_IMAGE_MIME_RE.test(mime) || (!mime && SUPPORTED_IMAGE_EXT_RE.test(lowerName))) {
    return true
  }
  return false
}

/**
 * 将粘贴/拖拽/选择进输入框的文件拆分为两路：
 * - PNG/JPEG/WebP 图片与 <= 剩余配额的 PDF 走附件上传（最多 maxAttachments、总计 <= maxAttachmentTotalBytes）；
 * - 不支持的文件类型、超大 PDF 或超出附件配额的文件，平滑退化为路径文本插入，不再报错阻断。
 */
export function classifyComposerIncomingFiles(
  files: readonly IncomingComposerFileMeta[],
  options: {
    currentAttachmentCount: number
    currentAttachmentBytes: number
    maxAttachments: number
    maxAttachmentTotalBytes: number
  },
): ClassifiedIncomingComposerFiles {
  const uploadableIndices: number[] = []
  const pathFallbackIndices: number[] = []
  const quotaExceededIndices: number[] = []
  const unsupportedIndices: number[] = []
  let count = Math.max(0, options.currentAttachmentCount)
  let totalBytes = Math.max(0, options.currentAttachmentBytes)

  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    const supported = isSupportedHubAttachmentFile(file) && file.size > 0
    if (!supported) {
      pathFallbackIndices.push(i)
      unsupportedIndices.push(i)
      continue
    }
    if (count < options.maxAttachments && totalBytes + file.size <= options.maxAttachmentTotalBytes) {
      uploadableIndices.push(i)
      count += 1
      totalBytes += file.size
    } else {
      pathFallbackIndices.push(i)
      quotaExceededIndices.push(i)
    }
  }

  return {
    uploadableIndices,
    pathFallbackIndices,
    quotaExceededIndices,
    unsupportedIndices,
    fallbackReason: pathFallbackIndices.length > 0 ? "unsupported_or_oversized" : null,
  }
}

export function insertComposerTextAtRange(
  currentText: string,
  insertedText: string,
  selectionStart: number,
  selectionEnd: number,
): { text: string; cursorPosition: number } {
  const safeStart = Math.max(0, Math.min(selectionStart, currentText.length))
  const safeEnd = Math.max(safeStart, Math.min(selectionEnd, currentText.length))
  const before = currentText.slice(0, safeStart)
  const after = currentText.slice(safeEnd)
  const needsLeadingBreak = before.length > 0 && !/[\s\n]$/.test(before)
  const needsTrailingBreak = after.length > 0 && !/^[\s\n]/.test(after)
  const block = `${needsLeadingBreak ? "\n" : ""}${insertedText}${needsTrailingBreak ? "\n" : ""}`
  const text = `${before}${block}${after}`
  return {
    text,
    cursorPosition: before.length + block.length,
  }
}

const HUB_PDF_ATTACHMENT_URL_RE = /^\/api\/lasp-hub\/attachments\/[A-Za-z0-9_-]+\/content$/

export function buildHubPdfViewerPath(
  attachmentUrl: string | null | undefined,
  name?: string | null,
): string | null {
  const cleanUrl = (attachmentUrl ?? "").trim()
  if (!HUB_PDF_ATTACHMENT_URL_RE.test(cleanUrl)) {
    return null
  }
  const title = (name ?? "").trim() || "PDF 附件"
  return `/pdf-viewer?src=${encodeURIComponent(cleanUrl)}&name=${encodeURIComponent(title)}`
}
