import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import ReactMarkdown from "react-markdown"

import { getSkillContent, listSkills, setSkillGroup, type SkillInfo } from "@/features/studio/studioApi"
import {
  AdaptiveResourceLayout,
  DetailLayout,
  ResourceCard,
  ResourceGrid,
  ResourceManagementLayout,
  StatusText,
  countBy,
  filterOptionsFromCounts,
  matchesQuery,
} from "@/shared/components/ResourceManagement"

export function SkillsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["skills"], queryFn: listSkills })
  const skills = data ?? []
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [activeGroup, setActiveGroup] = useState<string | null>(null)

  const groupOptions = useMemo(() => filterOptionsFromCounts(countBy(skills, (skill) => skill.group || "default"), skills.length), [skills])
  const filtered = useMemo(
    () =>
      skills.filter((skill) => {
        const group = skill.group || "default"
        if (activeGroup && group !== activeGroup) return false
        return matchesQuery(
          [
            skill.skill_id,
            skill.name,
            skill.description,
            skill.directory_path,
            skill.license,
            skill.compatibility,
            skill.allowed_tools,
            group,
            skill.metadata?.["display-name"],
            skill.metadata?.version,
          ],
          search,
        )
      }),
    [activeGroup, search, skills],
  )

  const selected = skills.find((skill) => skill.skill_id === selectedId) ?? null

  if (selected) {
    return (
      <AdaptiveResourceLayout
        list={
          <GroupedSkillCompactList
            skills={filtered.length > 0 ? filtered : skills}
            selectedId={selected.skill_id}
            onSelect={(skill) => setSelectedId(skill.skill_id)}
            onBack={() => setSelectedId(null)}
          />
        }
        detail={<SkillDetailView key={selected.skill_id} skill={selected} onBack={() => setSelectedId(null)} />}
      />
    )
  }

  return (
    <ResourceManagementLayout
      count={skills.length}
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="搜索 Skill 名称 / ID / 描述 / 分组..."
      primaryFilters={groupOptions}
      activePrimary={activeGroup}
      onPrimaryChange={setActiveGroup}
    >
      <StatusText isLoading={isLoading} error={error} empty={!isLoading && !error && filtered.length === 0} />
      <ResourceGrid>
        {filtered.map((skill) => (
          <ResourceCard
            key={skill.skill_id}
            title={skill.metadata?.["display-name"] || skill.name}
            identifier={
              <span>
                {skill.skill_id}{skill.metadata?.version ? `  v${skill.metadata.version}` : ""}
              </span>
            }
            description={skill.description}
            badges={
              <>
                <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-slate-500">{skill.group || "default"}</span>
                {skill.compatibility && <span className="truncate text-[10px] text-slate-600">{skill.compatibility}</span>}
              </>
            }
            onClick={() => setSelectedId(skill.skill_id)}
          />
        ))}
      </ResourceGrid>
    </ResourceManagementLayout>
  )
}

function GroupedSkillCompactList({
  skills,
  selectedId,
  onSelect,
  onBack,
}: {
  skills: SkillInfo[]
  selectedId: string
  onSelect: (skill: SkillInfo) => void
  onBack: () => void
}) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())
  const grouped = useMemo(() => {
    const groups = new Map<string, SkillInfo[]>()
    for (const skill of skills) {
      const group = skill.group || "default"
      groups.set(group, [...(groups.get(group) ?? []), skill])
    }
    return [...groups.entries()].sort(([a], [b]) => {
      if (a === "default") return 1
      if (b === "default") return -1
      return a.localeCompare(b)
    })
  }, [skills])

  return (
    <div>
      <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-300">
        返回平铺列表
      </button>
      <div className="space-y-4">
        {grouped.map(([group, groupSkills]) => {
          const collapsed = collapsedGroups.has(group)
          return (
            <section key={group}>
              <button
                type="button"
                onClick={() =>
                  setCollapsedGroups((current) => {
                    const next = new Set(current)
                    if (next.has(group)) next.delete(group)
                    else next.add(group)
                    return next
                  })
                }
                className="mb-1.5 flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left text-[11px] font-medium text-slate-600 transition hover:bg-white/[0.04] hover:text-slate-400"
                title={group}
              >
                <span className="truncate">{group}</span>
                <span className="shrink-0 text-[10px] text-slate-700">{collapsed ? "+" : "−"}</span>
              </button>
              {!collapsed && (
                <div className="space-y-1">
                  {groupSkills.map((skill) => {
                    const selected = skill.skill_id === selectedId
                    return (
                      <button
                        key={skill.skill_id}
                        type="button"
                        onClick={() => onSelect(skill)}
                        title={skill.metadata?.["display-name"] || skill.name}
                        className={[
                          "w-full truncate rounded-md px-2 py-1.5 text-left text-xs transition",
                          selected ? "bg-blue-500/10 text-slate-100" : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200",
                        ].join(" ")}
                      >
                        {skill.metadata?.["display-name"] || skill.name}
                      </button>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}

function SkillDetailView({ skill, onBack }: { skill: SkillInfo; onBack: () => void }) {
  const qc = useQueryClient()
  const [editingGroup, setEditingGroup] = useState(false)
  const [groupDraft, setGroupDraft] = useState(skill.group || "default")

  const groupMut = useMutation({
    mutationFn: () => setSkillGroup(skill.skill_id, groupDraft.trim() || "default"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["skills"] })
      setEditingGroup(false)
    },
  })

  const { data: contentData, isLoading: contentLoading, error: contentError } = useQuery({
    queryKey: ["skill-content", skill.skill_id],
    queryFn: () => getSkillContent(skill.skill_id),
  })

  return (
    <DetailLayout
      backLabel="返回平铺列表"
      title={skill.metadata?.["display-name"] || skill.name}
      identifier={skill.skill_id}
      onBack={onBack}
      hideBackButton
    >
      <div className="space-y-6 pb-8">
        <div className="grid grid-cols-2 gap-x-8 gap-y-3 rounded-lg border border-white/10 bg-white/[0.02] p-5 text-xs lg:grid-cols-4">
          <div>
            <dt className="text-slate-500">分组</dt>
            <dd className="mt-0.5">
              {editingGroup ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="w-32 rounded border border-white/20 bg-white/5 px-2 py-1 text-xs text-slate-200 outline-none focus:border-blue-500"
                    value={groupDraft}
                    onChange={(event) => setGroupDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") groupMut.mutate()
                      if (event.key === "Escape") setEditingGroup(false)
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
                  <button type="button" onClick={() => setEditingGroup(false)} className="text-xs text-slate-500 hover:text-slate-300">
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="text-left text-slate-300 hover:text-blue-400"
                  onClick={() => {
                    setGroupDraft(skill.group || "default")
                    setEditingGroup(true)
                  }}
                >
                  {skill.group || "default"}
                  <span className="ml-1.5 text-slate-600">编辑</span>
                </button>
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

        <div className="rounded-lg border border-white/10 bg-white/[0.02] p-6">
          <h3 className="mb-4 text-sm font-medium text-slate-400">SKILL.md</h3>
          {contentLoading && <div className="text-xs text-slate-500">加载中</div>}
          {contentError && <div className="text-xs text-red-400">加载失败</div>}
          {contentData?.content && (
            <div className="prose prose-invert max-w-none text-sm leading-relaxed text-slate-300 [&_a]:text-blue-400 [&_a]:no-underline hover:[&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-white/20 [&_blockquote]:pl-4 [&_blockquote]:text-slate-400 [&_code]:rounded [&_code]:bg-white/5 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-xs [&_h1]:text-lg [&_h1]:font-semibold [&_h1]:text-slate-100 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-slate-200 [&_h3]:text-sm [&_h3]:font-medium [&_h3]:text-slate-200 [&_hr]:border-white/10 [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_pre]:rounded-lg [&_pre]:bg-[#1a1b1e] [&_pre]:p-4 [&_pre]:text-xs [&_table]:text-xs [&_td]:px-3 [&_td]:py-1.5 [&_th]:border-b [&_th]:border-white/10 [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5">
              <ReactMarkdown>{contentData.content}</ReactMarkdown>
            </div>
          )}
        </div>
      </div>
    </DetailLayout>
  )
}

function MetaField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className={`mt-0.5 break-all text-slate-300 ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  )
}

