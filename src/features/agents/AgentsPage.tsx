import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Pencil, Plus, Trash2, X } from "lucide-react"
import { useCallback, useState } from "react"

import {
  createPromptSnippet,
  deletePromptSnippet,
  listAgents,
  listPromptSnippets,
  updatePromptSnippet,
} from "@/features/studio/studioApi"
import type { PromptSnippet } from "@/features/studio/studioApi"
import { Badge } from "@/shared/components/Badge"

type Tab = "agents" | "prompts"

export function AgentsPage() {
  const [tab, setTab] = useState<Tab>("agents")
  const [inEditor, setInEditor] = useState(false)

  return (
    <div className="flex h-full flex-col bg-[#101112]">
      {!inEditor && (
        <div className="flex shrink-0 items-center gap-1 border-b border-white/10 px-4">
          <TabButton active={tab === "agents"} onClick={() => setTab("agents")}>Agent 定义</TabButton>
          <TabButton active={tab === "prompts"} onClick={() => setTab("prompts")}>提示词模板</TabButton>
        </div>
      )}
      <div className={[
        "min-h-0 flex-1 px-6 py-5",
        inEditor ? "overflow-hidden" : "overflow-auto",
      ].join(" ")}>
        {tab === "agents" ? <AgentList /> : <PromptList onEditorChange={setInEditor} />}
      </div>
    </div>
  )
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={[
        "border-b-2 px-3 py-2 text-xs font-medium transition",
        active ? "border-white text-white" : "border-transparent text-slate-500 hover:text-slate-300",
      ].join(" ")}
    >
      {children}
    </button>
  )
}

/* ── Agent 定义列表 ── */

function AgentList() {
  const { data, isLoading, error } = useQuery({ queryKey: ["agents"], queryFn: listAgents })

  return (
    <>
      <header className="mb-4 flex items-center justify-end">
        <span className="text-xs text-slate-500">{data ? `${data.length} 个` : ""}</span>
      </header>
      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {data?.map((agent) => (
          <div key={agent.agent_id} className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-slate-100">{agent.name ?? agent.agent_id}</div>
                <div className="mt-1 truncate font-mono text-xs text-slate-500">{agent.agent_id}</div>
              </div>
              <Badge tone={agent.disabled ? "red" : "green"}>{agent.disabled ? "禁用" : "启用"}</Badge>
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-400">
              <span>分组 {agent.group}</span>
              <span>工具 {agent.tool_ids.length}</span>
              <span>MCP {agent.mcp_tools.length}</span>
              <span>Skill {agent.skill_ids.length}</span>
              <span>子Agent {agent.available_sub_agent_ids.length}</span>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

/* ── 提示词模板 CRUD ── */

type EditingSnippet = { mode: "create" } | { mode: "edit"; original: PromptSnippet }

function PromptList({ onEditorChange }: { onEditorChange: (open: boolean) => void }) {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ["prompts"], queryFn: listPromptSnippets })
  const [editing, setEditing] = useState<EditingSnippet | null>(null)
  const [activeCategory, setActiveCategory] = useState<string | null>(null)

  const openEditor = useCallback((e: EditingSnippet) => { setEditing(e); onEditorChange(true) }, [onEditorChange])
  const closeEditor = useCallback(() => { setEditing(null); onEditorChange(false) }, [onEditorChange])

  const deleteMut = useMutation({
    mutationFn: deletePromptSnippet,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["prompts"] }),
  })

  const handleDelete = useCallback(
    (name: string) => {
      if (confirm(`确认删除提示词片段「${name}」？`)) deleteMut.mutate(name)
    },
    [deleteMut],
  )

  /* 编辑/新建时，整个区域替换为全屏编辑器 */
  if (editing) {
    return (
      <SnippetEditor
        editing={editing}
        onClose={closeEditor}
      />
    )
  }

  const categories = data ? [...new Set(data.map((s) => s.category || "default"))] : []
  const filtered = data
    ? activeCategory ? data.filter((s) => (s.category || "default") === activeCategory) : data
    : []

  return (
    <>
      <header className="mb-4 flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          <button
            onClick={() => setActiveCategory(null)}
            className={[
              "shrink-0 rounded-full px-3 py-1 text-xs transition",
              activeCategory === null
                ? "bg-white/15 text-white"
                : "text-slate-500 hover:bg-white/8 hover:text-slate-300",
            ].join(" ")}
          >
            全部 {data ? data.length : ""}
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={[
                "shrink-0 rounded-full px-3 py-1 text-xs transition",
                activeCategory === cat
                  ? "bg-white/15 text-white"
                  : "text-slate-500 hover:bg-white/8 hover:text-slate-300",
              ].join(" ")}
            >
              {cat}
            </button>
          ))}
        </div>
        <button
          onClick={() => openEditor({ mode: "create" })}
          className="inline-flex shrink-0 items-center gap-1 rounded bg-white/10 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/15"
        >
          <Plus size={13} />
          新建
        </button>
      </header>

      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {filtered.map((snippet) => (
          <div key={snippet.name} className="group rounded-lg border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-slate-100">{snippet.name}</div>
                {!activeCategory && (
                  <div className="mt-1 text-xs text-slate-600">{snippet.category || "default"}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100">
                <button
                  onClick={() => openEditor({ mode: "edit", original: snippet })}
                  className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                  title="编辑"
                >
                  <Pencil size={13} />
                </button>
                <button
                  onClick={() => handleDelete(snippet.name)}
                  className="rounded p-1 text-slate-400 hover:bg-red-500/20 hover:text-red-400"
                  title="删除"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
            <div className="mt-3 line-clamp-3 whitespace-pre-wrap text-xs leading-5 text-slate-400">{snippet.text}</div>
          </div>
        ))}
      </div>
    </>
  )
}

/* ── 全屏编辑器面板：占满整个内容区，textarea 自适应高度 ── */

function SnippetEditor({ editing, onClose }: { editing: EditingSnippet; onClose: () => void }) {
  const qc = useQueryClient()
  const isCreate = editing.mode === "create"
  const original = editing.mode === "edit" ? editing.original : null

  const [name, setName] = useState(original?.name ?? "")
  const [text, setText] = useState(original?.text ?? "")
  const [category, setCategory] = useState(original?.category ?? "default")

  const createMut = useMutation({
    mutationFn: createPromptSnippet,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["prompts"] }); onClose() },
  })
  const updateMut = useMutation({
    mutationFn: (body: { new_name?: string; new_text?: string; new_category?: string }) =>
      updatePromptSnippet(original!.name, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["prompts"] }); onClose() },
  })

  const saving = createMut.isPending || updateMut.isPending
  const errorMsg = createMut.error?.message || updateMut.error?.message

  const handleSubmit = () => {
    if (!name.trim() || !text.trim()) return
    if (isCreate) {
      createMut.mutate({ name: name.trim(), text: text.trim(), category: category.trim() || "default" })
    } else {
      updateMut.mutate({
        new_name: name.trim() !== original!.name ? name.trim() : undefined,
        new_text: text.trim() !== original!.text ? text.trim() : undefined,
        new_category: category.trim() !== original!.category ? category.trim() : undefined,
      })
    }
  }

  return (
    <div className="flex h-full flex-col">
      {/* 顶栏：标题 + 操作按钮 */}
      <div className="mb-4 flex shrink-0 items-center justify-between">
        <span className="text-sm font-medium text-slate-200">{isCreate ? "新建提示词片段" : "编辑提示词片段"}</span>
        <div className="flex items-center gap-2">
          {errorMsg && <span className="text-xs text-red-400">{errorMsg}</span>}
          <button onClick={onClose} className="rounded px-3 py-1.5 text-xs text-slate-400 hover:text-white">取消</button>
          <button
            onClick={handleSubmit}
            disabled={saving || !name.trim() || !text.trim()}
            className="rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
          >
            {saving ? "保存中…" : "保存"}
          </button>
        </div>
      </div>

      {/* 名称 + 分类 */}
      <div className="mb-4 flex shrink-0 gap-4">
        <div className="flex-1">
          <label className="mb-1.5 block text-xs text-slate-500">片段名称</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="唯一描述名"
            className="w-full rounded border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
          />
        </div>
        <div className="w-48">
          <label className="mb-1.5 block text-xs text-slate-500">分类</label>
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="default"
            className="w-full rounded border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
          />
        </div>
      </div>

      {/* 文本编辑区：flex-1 占满剩余高度 */}
      <div className="min-h-0 flex-1">
        <label className="mb-1.5 block text-xs text-slate-500">提示词文本内容</label>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="输入提示词文本内容…"
          className="h-[calc(100%-24px)] w-full resize-none rounded border border-white/10 bg-white/5 px-4 py-3 font-mono text-sm leading-6 text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
        />
      </div>
    </div>
  )
}
