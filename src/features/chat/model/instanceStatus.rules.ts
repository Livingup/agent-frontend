import { fitsRetainedPayloads } from "@/features/chat/runtime/retainedPayloadBudget"

export type InstanceStatus =
  | { status: "idle" | "running"; waiting_reason: null }
  | { status: "waiting"; waiting_reason: "user_input" | "external_event" }

export type Unavailable = "missing" | "loading" | "error" | "unknown"
export type InteractionKey = {
  agent_instance_id: string
  task_id: string
  status_version: string
  interaction_id: string
  bubble_id: string
}
export type ActiveInteraction = InteractionKey & {
  conversation_id: string | null
  question: { text: string; text_format: string }
  options: { id: string; label: string; description?: string | null }[]
  allow_free_text: boolean
  created_at: string
}
export type Resolution = {
  interaction_id: string
  bubble_id: string
  kind: "answered" | "superseded"
  client_message_id: string | null
  selected_option_id: string | null
}
export type InstanceRow = {
  instance_id: string
  task_id: string
  agent_definition_id: string
  status: string
  waiting_reason?: string | null
  status_version?: string
  interaction_id?: string | null
  unavailable?: Unavailable
  activeInteraction?: ActiveInteraction
  resolution?: InteractionKey & Resolution
}
type Relation = { child_instance_id: string; released: boolean }
export type Inventory<T extends InstanceRow, R extends Relation> = {
  scene_id: string
  root_agent_instance_id: string | null
  task_id: string | null
  inventory_version: string
  agent_instances: T[]
  parent_child_relations: R[]
  active_interactions: ActiveInteraction[]
  interaction_resolutions: (InteractionKey & Resolution)[]
}
export type InventoryClock = {
  floor: string | null
  recoveryFloor?: string
  removed: ReadonlyMap<string, string>
  fallback: Unavailable
  refresh: boolean
}
type Scene<T extends InstanceRow, R extends Relation> = {
  sceneId: string
  inventory: InventoryClock
  agentInstances: Record<string, T>
  agentInstanceOrder: string[]
  rootAgentInstanceId: string | null
  parentChildRelations: R[]
  selectedAgentInstanceId: string | null
  agentInstance: T | null
  taskId: string
}

export function initialInventory(fallback: Unavailable = "loading"): InventoryClock {
  return { floor: null, removed: new Map(), fallback, refresh: false }
}

export function version(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) && compare(value, "9223372036854775807") <= 0
}

function idText(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.trim() === value
}

function ownerId(value: unknown): value is string {
  return idText(value) && !Object.prototype.hasOwnProperty.call(Object.prototype, value)
}

// Compare canonical decimals without rounding SQLite integers to JS Number.
function compare(a: string, b: string): number {
  return a.length - b.length || (a === b ? 0 : a < b ? -1 : 1)
}

export function validStatus(row?: InstanceRow | null): InstanceStatus | null {
  if (!row || row.unavailable || !version(row.status_version)) return null
  const { status, waiting_reason } = row
  if ((status === "idle" || status === "running") && waiting_reason === null) return { status, waiting_reason }
  if (status === "waiting" && (waiting_reason === "user_input" || waiting_reason === "external_event")) {
    return { status, waiting_reason }
  }
  return null
}

const waitByInstances = new WeakMap<Record<string, InstanceRow>, boolean>()
export function hasUserWait(instances: Record<string, InstanceRow>): boolean {
  const cached = waitByInstances.get(instances)
  if (cached !== undefined) return cached
  const waiting = Object.values(instances).some((row) => validStatus(row)?.waiting_reason === "user_input")
  waitByInstances.set(instances, waiting)
  return waiting
}

function unavailable<T extends InstanceRow>(row: T, reason: Unavailable): T {
  return { ...row, status: "", waiting_reason: null, status_version: undefined, interaction_id: null,
    unavailable: reason, activeInteraction: undefined, resolution: undefined }
}

export function invalidateInventory<T extends InstanceRow, R extends Relation>(
  scene: Scene<T, R>, reason: Unavailable, recoveryFloor?: string,
 ) {
  const agentInstances = Object.fromEntries(Object.entries(scene.agentInstances).map(([id, row]) =>
    [id, row.unavailable === "missing" ? row : unavailable(row, reason)])) as Record<string, T>
  return { agentInstances, agentInstance: agentInstances[scene.selectedAgentInstanceId ?? ""] ?? null,
    inventory: { ...initialInventory(reason), recoveryFloor, refresh: Boolean(recoveryFloor) } }
}

function conflict(current: InstanceRow, row: InstanceRow): boolean {
  return current.status !== row.status || current.waiting_reason !== row.waiting_reason
    || current.task_id !== row.task_id
    || Boolean(current.interaction_id && row.interaction_id && row.interaction_id !== current.interaction_id)
}

function retry(clock: InventoryClock) {
  return { inventory: { ...clock, refresh: true } }
}

/** A receipt may fill in policy/usage metadata at the same version, never replace status. */
export function mergeStatus<T extends InstanceRow, R extends Relation>(
  scene: Scene<T, R>, row: T, operation: "receipt" | "change" | "remove",
): Partial<Scene<T, R>> {
  const { inventory, agentInstances, rootAgentInstanceId } = scene
  const { instance_id: id, status_version: v } = row
  if (!inventory.floor || !rootAgentInstanceId || !ownerId(id) || !version(v)) return retry(inventory)
  const old = agentInstances[id]
  const tombstone = inventory.removed.get(id)
  if (tombstone && compare(v, tombstone) <= 0) return compare(v, tombstone) === 0 && operation !== "remove" ? retry(inventory) : {}
  if (old?.status_version === v) {
    if (operation === "remove" || conflict(old, row)) return retry(inventory)
    const resolution = validatedResolution(row.resolution, row, old.activeInteraction?.bubble_id)
    if (old.unavailable || (operation !== "receipt" && (!resolution || old.resolution))) return {}
    const updated = { ...old, ...(operation === "receipt" ? row : {}), unavailable: old.unavailable, interaction_id: old.interaction_id,
      activeInteraction: old.activeInteraction, resolution: old.resolution ?? resolution }
    return { agentInstances: { ...agentInstances, [id]: updated },
      ...(scene.selectedAgentInstanceId === id ? { agentInstance: updated } : {}) }
  }
  if (compare(v, inventory.floor) <= 0 || (old?.status_version && compare(v, old.status_version) < 0)) return {}
  if (!idText(row.task_id) || row.task_id !== agentInstances[rootAgentInstanceId]?.task_id
    || (old && old.task_id !== row.task_id)) return retry(inventory)
  if (operation === "remove") {
    if (id === rootAgentInstanceId) return retry(inventory)
    const removed = new Map(inventory.removed).set(id, v)
    if (!fitsRetainedPayloads(Array.from(removed.entries()))) {
      let recoveryFloor = v
      for (const value of removed.values()) if (compare(value, recoveryFloor) > 0) recoveryFloor = value
      for (const item of Object.values(agentInstances)) {
        if (item.status_version && compare(item.status_version, recoveryFloor) > 0) recoveryFloor = item.status_version
      }
      return invalidateInventory(scene, "loading", recoveryFloor)
    }
    const history = old ? unavailable(old, "missing") : null
    return { inventory: { ...inventory, removed, refresh: true },
      ...(history ? { agentInstances: { ...agentInstances, [id]: history } } : {}),
      ...(scene.selectedAgentInstanceId === id ? { agentInstance: history } : {}),
      parentChildRelations: scene.parentChildRelations.map((r) => r.child_instance_id === id ? { ...r, released: true } : r) }
  }
  // IDs are not reused. Only a complete snapshot may establish a new binding.
  if (tombstone || old?.unavailable === "missing" || (!old && operation === "receipt")) return retry(inventory)
  if (!idText(row.agent_definition_id)) return retry(inventory)
  const updated = { ...old, ...row, activeInteraction: undefined, resolution: validatedResolution(row.resolution, row),
    interaction_id: row.interaction_id ?? null, unavailable: validStatus(row) ? undefined : "unknown" as const }
  return { ...retry(inventory), agentInstances: { ...agentInstances, [id]: updated },
    ...(old ? {} : { agentInstanceOrder: [...scene.agentInstanceOrder, id] }),
    ...(scene.selectedAgentInstanceId === id ? { agentInstance: updated } : {}) }
}

function matches(key: InteractionKey | undefined, row: InstanceRow): key is InteractionKey {
  return Boolean(key && key.agent_instance_id === row.instance_id && key.task_id === row.task_id
    && key.status_version === row.status_version && idText(key.interaction_id) && idText(key.bubble_id))
}

function validatedResolution(value: InstanceRow["resolution"], row: InstanceRow, activeBubble?: string) {
  if (!value || !matches(value, row) || value.bubble_id === activeBubble) return undefined
  if (value.kind !== "superseded" && value.kind !== "answered") return undefined
  if (value.client_message_id !== null && !idText(value.client_message_id)) return undefined
  if (value.selected_option_id !== null && !idText(value.selected_option_id)) return undefined
  return value
}

function validQuestion(request: ActiveInteraction, row: InstanceRow): boolean {
  return (!row.interaction_id || row.interaction_id === request.interaction_id)
    && typeof request.question?.text === "string" && idText(request.created_at)
    && typeof request.allow_free_text === "boolean" && Array.isArray(request.options)
    && request.options.every((option) => idText(option?.id) && typeof option.label === "string"
      && (option.description == null || typeof option.description === "string"))
    && new Set(request.options.map((option) => option.id)).size === request.options.length
}

/** H covers absence, unlike an individual event; preserve every local change above H. */
export function mergeInventory<T extends InstanceRow, R extends Relation>(
  scene: Scene<T, R>, snapshot: Inventory<T, R>,
): Partial<Scene<T, R>> {
  const { inventory } = scene
  const { inventory_version: h, root_agent_instance_id: root, agent_instances: rows, task_id: task } = snapshot
  if (snapshot.scene_id !== scene.sceneId) return {}
  const invalid = () => {
    if (inventory.floor) return retry(inventory)
    const reset = invalidateInventory(scene, "unknown", inventory.recoveryFloor)
    return { ...reset, ...retry(reset.inventory) }
  }
  if (!Array.isArray(rows) || !Array.isArray(snapshot.parent_child_relations)
      || !Array.isArray(snapshot.active_interactions) || !Array.isArray(snapshot.interaction_resolutions)) return invalid()
  const empty = h === "0" && root === null && !rows.length && !snapshot.active_interactions.length
    && !snapshot.interaction_resolutions.length && !snapshot.parent_child_relations.length
  if (!empty && (!version(h) || !ownerId(root) || !idText(task) || !rows.some((item) => item?.instance_id === root))) return invalid()
  const rebound = root !== scene.rootAgentInstanceId
  if (!rebound && inventory.recoveryFloor && compare(h, inventory.recoveryFloor) < 0) return retry(inventory)
  if (!rebound && inventory.floor && compare(h, inventory.floor) < 0) return {}
  if (!rebound && root && inventory.floor && scene.agentInstances[root]?.task_id !== task) {
    const binding = rows.find((row) => row?.instance_id === root)?.status_version
    if (!version(binding) || compare(binding, inventory.floor) <= 0 || Object.values(scene.agentInstances).some((item) =>
      item.status_version && compare(item.status_version, binding) >= 0)) return retry(inventory)
    for (const removed of inventory.removed.values()) if (compare(removed, binding) >= 0) return retry(inventory)
  }
  const seen = new Set<string>()
  for (const row of rows) {
    if (!ownerId(row?.instance_id) || row.task_id !== task || seen.has(row.instance_id)
        || !idText(row.agent_definition_id) || (version(row.status_version) && compare(row.status_version, h) > 0)) return invalid()
    const prior = scene.agentInstances[row.instance_id]
    if (!rebound && inventory.floor && (!prior || prior.unavailable === "missing")
        && (!version(row.status_version) || compare(row.status_version, inventory.floor) <= 0)) return invalid()
    seen.add(row.instance_id)
  }
  if (snapshot.parent_child_relations.some((r) => !ownerId(r?.child_instance_id)
      || typeof r.released !== "boolean" || (r.released && seen.has(r.child_instance_id)))) return invalid()
  for (const list of [snapshot.active_interactions, snapshot.interaction_resolutions]) {
    const owners = new Set<string>()
    for (const item of list) {
      if (!seen.has(item?.agent_instance_id) || owners.has(item.agent_instance_id)) return invalid()
      owners.add(item.agent_instance_id)
    }
  }
  const removed = new Map<string, string>()
  if (!rebound) for (const [id, v] of inventory.removed) if (compare(v, h) > 0) removed.set(id, v)
  const active = new Map(snapshot.active_interactions.map((item) => [item.agent_instance_id, item]))
  const resolutions = new Map(snapshot.interaction_resolutions.map((item) => [item.agent_instance_id, item]))
  const next: Record<string, T> = Object.create(null)
  const preserve = new Set<string>()
  let refresh = removed.size > 0
  if (!rebound) for (const [id, old] of Object.entries(scene.agentInstances)) {
    if (old.status_version && compare(old.status_version, h) > 0) {
      next[id] = old
      preserve.add(id)
      refresh = true
    } else if (!seen.has(id) || removed.has(id)) {
      if (!removed.has(id) && old.unavailable !== "missing" && (h === inventory.floor || old.status_version === h)) {
        return retry(inventory)
      }
      next[id] = old.unavailable === "missing" ? old : unavailable(old, "missing")
    }
  }
  for (const row of rows) {
    const id = row.instance_id
    if (preserve.has(id) || removed.has(id)) continue
    const old = rebound ? undefined : scene.agentInstances[id]
    const request = active.get(id)
    const resolution = resolutions.get(id)
    const valid = validStatus(row)
    const question = valid?.waiting_reason === "user_input" && matches(request, row) && validQuestion(request, row)
      ? request : undefined
    const settled = validatedResolution(resolution, row, question?.bubble_id)
    if ((resolution && !settled) || (request && !question)) refresh = true
    const candidate = { ...old, ...row, unavailable: valid ? undefined : "unknown" as const,
      status_version: version(row.status_version) ? row.status_version : undefined,
      activeInteraction: question, interaction_id: question?.interaction_id ?? row.interaction_id ?? null,
      resolution: settled }
    if (old?.status_version && old.status_version === row.status_version && old.activeInteraction
      && old.activeInteraction.bubble_id !== question?.bubble_id) {
      next[id] = old
      refresh = true
      continue
    }
    if (old?.status_version && (!candidate.status_version || compare(old.status_version, candidate.status_version) > 0
      || (old.status_version === candidate.status_version && validStatus(old) && conflict(old, candidate)))) {
      next[id] = old
      refresh = true
      continue
    }
    const deletion = !rebound && inventory.removed.get(id)
    if (deletion || (inventory.floor && old?.unavailable === "missing")) return invalid()
    if (!valid || (valid.waiting_reason === "user_input" && !question)) refresh = true
    next[id] = candidate
  }
  const order = [...new Set([...(rebound ? [] : scene.agentInstanceOrder), ...Object.keys(next)])].filter((id) => next[id])
  const selected = scene.selectedAgentInstanceId && next[scene.selectedAgentInstanceId] ? scene.selectedAgentInstanceId : root || null
  const relations = snapshot.parent_child_relations.filter((r) => !preserve.has(r.child_instance_id) && next[r.child_instance_id]?.unavailable !== "missing")
  if (!rebound) for (const relation of scene.parentChildRelations) {
    const id = relation.child_instance_id
    if (preserve.has(id)) relations.push(relation)
    else if (next[id]?.unavailable === "missing") relations.push({ ...relation, released: true })
  }
  return { inventory: { floor: h, removed, refresh, fallback: empty ? "missing" : "unknown" },
    agentInstances: next, agentInstanceOrder: order, parentChildRelations: relations,
    agentInstance: selected ? next[selected] : null, selectedAgentInstanceId: selected,
    rootAgentInstanceId: root || null, taskId: task ?? "" }
}
