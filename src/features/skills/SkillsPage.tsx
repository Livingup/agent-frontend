import { useQuery } from "@tanstack/react-query"

import { listSkills } from "@/features/studio/studioApi"

export function SkillsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["skills"], queryFn: listSkills })

  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      <header className="mb-5 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-slate-100">Skill 管理</h1>
        <span className="text-xs text-slate-500">{data ? `${data.length} 个` : ""}</span>
      </header>

      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {data?.map((skill) => (
          <div key={skill.skill_id} className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
            <div className="text-sm font-medium text-slate-100">{skill.name}</div>
            <div className="mt-1 truncate font-mono text-xs text-slate-500">{skill.skill_id}</div>
            {skill.description && (
              <div className="mt-2 line-clamp-2 text-xs text-slate-400">{skill.description}</div>
            )}
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">
              {skill.license && <span>许可 {skill.license}</span>}
              {skill.compatibility && <span>兼容 {skill.compatibility}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
