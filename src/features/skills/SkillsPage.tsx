import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import ReactMarkdown from "react-markdown"

import { listSkills, setSkillGroup, getSkillContent, type SkillInfo } from "@/features/studio/studioApi"

/* ── helpers ─────────────────────────────────────────────── */

function collectGroups(skills: SkillInfo[]): string[] {
  const set = new Set<string>()
  for (const s of skills) set.add(s.group || "default")
  return [...set].sort((a, b) => {
    if (a === "default") return 1
    if (b === "default") return -1
    return a.localeCompare(b)
  })
}

/* ── page（列表 ↔ 详情 两视图切换） ──────────────────────── */

export function SkillsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["skills"], queryFn: listSkills })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [activeGroup, setActiveGroup] = useState<string | null>(null)

  const groups = useMemo(() => (data ? collectGroups(data) : []), [data])
  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const skill of data ?? []) {
      const group = skill.group || "default"
      counts.set(group, (counts.get(group) ?? 0) + 1)
    }
    return counts
  }, [data])
  const filtered = useMemo(() => {
    if (!data) return []
    if (!activeGroup) return data
    return data.filter((s) => (s.group || "default") === activeGroup)
  }, [data, activeGroup])

  const selected = data?.find((s) => s.skill_id === selectedId) ?? null

  // ── 详情视图 ──
  if (selected) {
    return <SkillDetailView skill={selected} onBack={() => setSelectedId(null)} />
  }

  // ── 列表视图 ──
  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      <header className="mb-5 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-slate-100">Skill 管理</h1>
        <span className="text-xs text-slate-500">{data ? `${data.length} 个` : ""}</span>
      </header>

      {/* 分组标签过滤：对齐提示词模板的标签风格 */}
      {groups.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => setActiveGroup(null)}
            className={`text-sm transition ${
              activeGroup === null
                ? "rounded-full bg-white/15 px-4 py-1.5 text-slate-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            全部{activeGroup === null ? ` ${data?.length ?? 0}` : ""}
          </button>
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setActiveGroup(g === activeGroup ? null : g)}
              className={`text-sm transition ${
                activeGroup === g
                  ? "rounded-full bg-white/15 px-4 py-1.5 text-slate-100"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {g}{activeGroup === g ? ` ${groupCounts.get(g) ?? 0}` : ""}
            </button>
          ))}
        </div>
      )}

      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}

      {/* 卡片网格 */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {filtered.map((skill) => (
          <button
            key={skill.skill_id}
            type="button"
            onClick={() => setSelectedId(skill.skill_id)}
            className="rounded-lg border border-white/10 bg-white/[0.03] p-4 text-left transition hover:border-white/20 hover:bg-white/[0.05]"
          >
            <div className="text-sm font-medium text-slate-100">
              {skill.metadata?.["display-name"] || skill.name}
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
              <span className="truncate font-mono">{skill.skill_id}</span>
              {skill.metadata?.version && <span className="shrink-0">v{skill.metadata.version}</span>}
            </div>
            {skill.description && (
              <div className="mt-2 line-clamp-2 text-xs text-slate-400">{skill.description}</div>
            )}
            <div className="mt-3 flex items-center gap-2">
              <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-slate-500">
                {skill.group || "default"}
              </span>
              {skill.compatibility && (
                <span className="truncate text-[10px] text-slate-600">{skill.compatibility}</span>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

/* ── 全宽详情视图 ────────────────────────────────────────── */

function SkillDetailView({ skill, onBack }: { skill: SkillInfo; onBack: () => void }) {
  const qc = useQueryClient()
  const [editingGroup, setEditingGroup] = useState(false)
  const [groupDraft, setGroupDraft] = useState(skill.group)

  const groupMut = useMutation({
    mutationFn: () => setSkillGroup(skill.skill_id, groupDraft),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["skills"] })
      setEditingGroup(false)
    },
  })

  const { data: contentData, isLoading: contentLoading } = useQuery({
    queryKey: ["skill-content", skill.skill_id],
    queryFn: () => getSkillContent(skill.skill_id),
  })

  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      {/* 返回 + 标题 */}
      <button
        type="button"
        onClick={onBack}
        className="mb-4 text-xs text-slate-500 hover:text-slate-300"
      >
        ← 返回 Skill 列表
      </button>

      <div className="mb-6">
        <h1 className="text-xl font-semibold text-slate-100">
          {skill.metadata?.["display-name"] || skill.name}
        </h1>
        <span className="font-mono text-xs text-slate-500">{skill.skill_id}</span>
      </div>

      {/* 元数据 */}
      <div className="mb-6 grid grid-cols-2 gap-x-8 gap-y-3 rounded-lg border border-white/10 bg-white/[0.02] p-5 text-xs lg:grid-cols-4">
        {/* 分组（可编辑） */}
        <div>
          <dt className="text-slate-500">分组</dt>
          <dd className="mt-0.5">
            {editingGroup ? (
              <div className="flex items-center gap-2">
                <input
                  className="w-28 rounded border border-white/20 bg-white/5 px-2 py-1 text-xs text-slate-200 outline-none focus:border-blue-500"
                  value={groupDraft}
                  onChange={(e) => setGroupDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") groupMut.mutate()
                    if (e.key === "Escape") setEditingGroup(false)
                  }}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => groupMut.mutate()}
                  disabled={groupMut.isPending}
                  className="rounded bg-blue-600 px-2 py-1 text-xs text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => setEditingGroup(false)}
                  className="text-xs text-slate-500 hover:text-slate-300"
                >
                  取消
                </button>
              </div>
            ) : (
              <span
                className="cursor-pointer text-slate-300 hover:text-blue-400"
                onClick={() => { setGroupDraft(skill.group); setEditingGroup(true) }}
              >
                {skill.group}
                <span className="ml-1.5 text-slate-600 hover:text-blue-400">编辑</span>
              </span>
            )}
          </dd>
        </div>

        {skill.metadata?.version && <MetaField label="版本" value={`v${skill.metadata.version}`} />}
        {skill.license && <MetaField label="许可" value={skill.license} />}
        {skill.compatibility && <MetaField label="兼容性" value={skill.compatibility} />}
        <div className="col-span-2 lg:col-span-4">
          <MetaField label="描述" value={skill.description} />
        </div>
        <div className="col-span-2 lg:col-span-4">
          <MetaField label="目录" value={skill.directory_path} mono />
        </div>
        {skill.allowed_tools && (
          <div className="col-span-2 lg:col-span-4">
            <MetaField label="允许的工具" value={skill.allowed_tools} mono />
          </div>
        )}
      </div>

      {/* SKILL.md 正文 */}
      <div className="rounded-lg border border-white/10 bg-white/[0.02] p-6">
        <h3 className="mb-4 text-sm font-medium text-slate-400">SKILL.md</h3>
        {contentLoading && <div className="text-xs text-slate-500">加载中…</div>}
        {contentData?.content && (
          <div className="prose prose-invert max-w-none text-sm leading-relaxed text-slate-300 [&_h1]:text-lg [&_h1]:font-semibold [&_h1]:text-slate-100 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-slate-200 [&_h3]:text-sm [&_h3]:font-medium [&_h3]:text-slate-200 [&_p]:my-2 [&_code]:text-xs [&_code]:bg-white/5 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_pre]:bg-[#1a1b1e] [&_pre]:p-4 [&_pre]:rounded-lg [&_pre]:text-xs [&_a]:text-blue-400 [&_a]:no-underline hover:[&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_hr]:border-white/10 [&_blockquote]:border-l-2 [&_blockquote]:border-white/20 [&_blockquote]:pl-4 [&_blockquote]:text-slate-400 [&_table]:text-xs [&_th]:text-left [&_th]:px-3 [&_th]:py-1.5 [&_th]:border-b [&_th]:border-white/10 [&_td]:px-3 [&_td]:py-1.5">
            <ReactMarkdown>{contentData.content}</ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  )
}

function MetaField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className={`mt-0.5 text-slate-300 break-all ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  )
}
