import type { FocusContextErrorKind, FocusProblemDto, FocusSnapshotDto } from "@/features/chat/api/focusContextApi"

export type FocusConclusionNode = { segmentId: string; outcomeText: string; conclusion: string }
export type FocusProblemNode = {
  problemId: string; title: string; depth: number; statusText: string
  conclusionText: string | null; conclusionLabel: string | null; conclusionHistory: FocusConclusionNode[]
  compactionText: string | null; tokensText: string | null; errorText: string | null
}
export type FocusProblemListView = { nodes: FocusProblemNode[]; total: number; hiddenCount: number }
const outcomes = { solved: "已解决", unsolvable: "无法解决", obsolete: "已过时", shelved: "已挂起" }
const compactions = { none: null, pending: "待整理", running: "整理中", applied: "已整理", failed: "整理失败" }

export function buildFocusProblemListView(snapshot?: FocusSnapshotDto): FocusProblemListView {
  if (!snapshot) return { nodes: [], total: 0, hiddenCount: 0 }
  const problems = snapshot.problems
  const byId = new Map(problems.map((p) => [p.problem_id, p]))
  const children = new Map<string | null, FocusProblemDto[]>()
  for (const p of problems) {
    const parent = p.parent_id && byId.has(p.parent_id) && p.parent_id !== p.problem_id ? p.parent_id : null
    children.set(parent, [...(children.get(parent) ?? []), p])
  }
  const nodes: FocusProblemNode[] = []
  const seen = new Set<string>()
  const visit = (p: FocusProblemDto, depth: number) => {
    if (seen.has(p.problem_id)) return
    seen.add(p.problem_id)
    nodes.push({
      problemId: p.problem_id, title: p.title, depth,
      statusText: p.state === "open" ? "进行中" : p.state === "shelved" ? "已挂起" : p.outcome ? outcomes[p.outcome] : "已关闭",
      conclusionText: p.conclusion || null,
      conclusionLabel: p.conclusion ? p.state === "open" ? "上次阶段结论" : p.state === "shelved" ? "阶段结论" : "最终结论" : null,
      conclusionHistory: (p.conclusion_history ?? []).map((entry) => ({
        segmentId: entry.segment_id, outcomeText: outcomes[entry.outcome], conclusion: entry.conclusion,
      })),
      compactionText: compactions[p.compaction],
      tokensText: p.tokens_before != null && p.tokens_after != null ? `${p.tokens_before}→${p.tokens_after} tokens` : null,
      errorText: p.error || null,
    })
    for (const child of children.get(p.problem_id) ?? []) visit(child, depth + 1)
  }
  for (const p of children.get(null) ?? []) visit(p, 0)
  // Malformed cycles are rendered once instead of hanging the inspector.
  for (const p of problems) if (!seen.has(p.problem_id)) visit(p, 0)
  return { nodes, total: snapshot.total, hiddenCount: Math.max(0, snapshot.total - problems.length) }
}

export function focusContextErrorView(kind: FocusContextErrorKind, message: string) {
  return {
    title: kind === "storage_unavailable" ? "问题列表存储暂不可用" : kind === "agent_not_found" ? "Agent 实例不存在" : "无法加载问题列表",
    message, retryable: kind !== "agent_not_found",
  }
}
