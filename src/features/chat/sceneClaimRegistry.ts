/**
 * Scene 占用注册表 —— 同浏览器内防止多 Tab 同时驱动同一 scene。
 *
 * 设计：
 * - localStorage 共享存储 + 心跳时间戳 + beforeunload 释放，零 BroadcastChannel。
 * - 校验时机只有一个：用户在 SceneSelector 上点击场景的瞬间，同步读 localStorage 判断。
 *   被占用 → 调用方负责拒绝进入并提示用户。未占用 → 调用方进入后再调 claimScene 注册。
 * - 心跳定时器只在本 Tab 持有至少一个 claim 时存在；释放最后一个 claim 后停掉。
 * - "stale" 阈值远大于心跳间隔，用于自动回收 crash 残留 claim，不引入显式仲裁。
 *
 * 不是后端独占锁的替代品，跨浏览器/跨机器场景不在拦截范围内。
 */

const STORAGE_KEY = "spread-ai-scene-claims-v1"
const HEARTBEAT_INTERVAL_MS = 3_000
const STALE_THRESHOLD_MS = 10_000

type ClaimEntry = { tabId: string; lastSeenAt: number }
type ClaimMap = Record<string, ClaimEntry>

const SELF_TAB_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? `tab-${crypto.randomUUID()}`
    : `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`

const heldKeys = new Set<string>()
let heartbeatIntervalId: ReturnType<typeof setInterval> | null = null

function readClaims(): ClaimMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object") return {}
    return parsed as ClaimMap
  } catch {
    return {}
  }
}

function writeClaims(claims: ClaimMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(claims))
  } catch {
    // localStorage 不可用 / 配额耗尽：吞掉。最坏情况是退化为不拦截。
  }
}

function pruneStale(claims: ClaimMap, now: number): ClaimMap {
  const result: ClaimMap = {}
  for (const [k, v] of Object.entries(claims)) {
    if (v && typeof v.lastSeenAt === "number" && now - v.lastSeenAt < STALE_THRESHOLD_MS) {
      result[k] = v
    }
  }
  return result
}

function ensureHeartbeat(): void {
  if (heartbeatIntervalId !== null) return
  heartbeatIntervalId = setInterval(() => {
    if (heldKeys.size === 0) return
    const now = Date.now()
    const claims = pruneStale(readClaims(), now)
    for (const k of heldKeys) {
      claims[k] = { tabId: SELF_TAB_ID, lastSeenAt: now }
    }
    writeClaims(claims)
  }, HEARTBEAT_INTERVAL_MS)
}

function stopHeartbeatIfIdle(): void {
  if (heldKeys.size === 0 && heartbeatIntervalId !== null) {
    clearInterval(heartbeatIntervalId)
    heartbeatIntervalId = null
  }
}

/**
 * 把 key 注册为本 Tab 持有。重复 claim 同 key 是幂等的，仅刷新时间戳。
 */
export function claimScene(key: string): void {
  const now = Date.now()
  const claims = pruneStale(readClaims(), now)
  claims[key] = { tabId: SELF_TAB_ID, lastSeenAt: now }
  writeClaims(claims)
  heldKeys.add(key)
  ensureHeartbeat()
}

/**
 * 释放 key。仅当 storage 中该 key 仍属于本 Tab 时才删除，避免误删后到 Tab 已接管的条目。
 */
export function releaseScene(key: string): void {
  heldKeys.delete(key)
  const claims = readClaims()
  if (claims[key]?.tabId === SELF_TAB_ID) {
    delete claims[key]
    writeClaims(claims)
  }
  stopHeartbeatIfIdle()
}

/**
 * 同步判断 key 是否被同浏览器内其他 Tab 占用。
 * - 未占用 / 仅本 Tab 占用 → `{ claimed: false }`。
 * - 被其他 Tab 占用 → `{ claimed: true, ownerTabId }`。
 * - 自动忽略已 stale（超过 STALE_THRESHOLD_MS 未续期）的条目。
 */
export function isClaimedByOther(key: string): { claimed: boolean; ownerTabId?: string } {
  const now = Date.now()
  const claims = pruneStale(readClaims(), now)
  const entry = claims[key]
  if (!entry) return { claimed: false }
  if (entry.tabId === SELF_TAB_ID) return { claimed: false }
  return { claimed: true, ownerTabId: entry.tabId }
}

/**
 * 同步返回当前所有被"其他 Tab"占用的 claim key 集合。本 Tab 自身持有的 key 不在结果中。
 * 已 stale 的条目也不在结果中。用于 SceneSelector 之类的场景列表视图灰掉被占用条目。
 */
export function getKeysClaimedByOther(): Set<string> {
  const now = Date.now()
  const claims = pruneStale(readClaims(), now)
  const result = new Set<string>()
  for (const [k, v] of Object.entries(claims)) {
    if (v.tabId !== SELF_TAB_ID) result.add(k)
  }
  return result
}

/**
 * 订阅"被其他 Tab 占用"集合的变化。注册时立即回调一次初始值。
 *
 * 触发机制：
 * - `storage` 事件：其他 Tab 调用 claimScene / releaseScene 写入 localStorage 时触发。
 * - 2s 定时 poll：兜底 stale 过期这种"无写入"场景（crash 残留的回收）。
 *
 * 返回取消订阅函数，组件卸载时调用。
 */
export function subscribeOccupiedKeys(cb: (keys: Set<string>) => void): () => void {
  if (typeof window === "undefined") {
    cb(new Set())
    return () => {}
  }
  const emit = () => cb(getKeysClaimedByOther())
  emit()
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) emit()
  }
  window.addEventListener("storage", onStorage)
  const intervalId = setInterval(emit, 2_000)
  return () => {
    window.removeEventListener("storage", onStorage)
    clearInterval(intervalId)
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    if (heldKeys.size === 0) return
    const claims = readClaims()
    let changed = false
    for (const k of heldKeys) {
      if (claims[k]?.tabId === SELF_TAB_ID) {
        delete claims[k]
        changed = true
      }
    }
    if (changed) writeClaims(claims)
  })
}
