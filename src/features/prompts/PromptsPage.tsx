import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus, Trash2 } from "lucide-react"
import { useCallback, useMemo, useState } from "react"

import {
  createPromptSnippet,
  deletePromptSnippet,
  listPromptSnippets,
  updatePromptSnippet,
  type PromptSnippet,
} from "@/features/studio/studioApi"
import {
  AdaptiveResourceLayout,
  CompactResourceList,
  DetailLayout,
  ResourceCard,
  ResourceGrid,
  ResourceManagementLayout,
  StatusText,
  countBy,
  filterOptionsFromCounts,
  matchesQuery,
} from "@/shared/components/ResourceManagement"

type EditingSnippet = { mode: "create" } | { mode: "edit"; original: PromptSnippet }

export function PromptsPage() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ["prompts"], queryFn: listPromptSnippets })
  const snippets = data ?? []
  const [search, setSearch] = useState("")
  const [activeCategory, setActiveCategory] = useState<string | null>(null)
  const [editing, setEditing] = useState<EditingSnippet | null>(null)

  const categoryOptions = useMemo(
    () => filterOptionsFromCounts(countBy(snippets, (snippet) => snippet.category || "default"), snippets.length),
    [snippets],
  )
  const filtered = useMemo(
    () =>
      snippets.filter((snippet) => {
        const category = snippet.category || "default"
        if (activeCategory && category !== activeCategory) return false
        return matchesQuery([snippet.name, snippet.text, category], search)
      }),
    [activeCategory, search, snippets],
  )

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

  if (editing) {
    const selectedKey = editing.mode === "edit" ? editing.original.name : "__create"
    return (
      <AdaptiveResourceLayout
        list={
          <CompactResourceList
            title="提示词模板"
            items={filtered}
            selectedKey={selectedKey}
            onSelect={(snippet) => setEditing({ mode: "edit", original: snippet })}
            getKey={(snippet) => snippet.name}
            getTitle={(snippet) => snippet.name}
            getSubtitle={(snippet) => snippet.category || "default"}
            onBack={() => setEditing(null)}
          />
        }
        detail={<SnippetEditor editing={editing} onClose={() => setEditing(null)} />}
      />
    )
  }

  return (
    <ResourceManagementLayout
      title="提示词模板"
      count={snippets.length}
      action={
        <button
          type="button"
          onClick={() => setEditing({ mode: "create" })}
          className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500"
        >
          <Plus size={13} />
          新建
        </button>
      }
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="搜索提示词名称 / 内容 / 分类..."
      primaryFilters={categoryOptions}
      activePrimary={activeCategory}
      onPrimaryChange={setActiveCategory}
    >
      <StatusText isLoading={isLoading} error={error} empty={!isLoading && !error && filtered.length === 0} />
      <ResourceGrid>
        {filtered.map((snippet) => (
          <ResourceCard
            key={snippet.name}
            title={snippet.name}
            identifier={snippet.category || "default"}
            description={snippet.text}
            actions={<span className="text-xs text-slate-400">{snippet.text.length} 字</span>}
            badges={
              <button
                type="button"
                onClick={() => handleDelete(snippet.name)}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-red-400 hover:bg-red-500/10 hover:text-red-300"
              >
                <Trash2 size={12} />
                删除
              </button>
            }
            onClick={() => setEditing({ mode: "edit", original: snippet })}
          />
        ))}
      </ResourceGrid>
    </ResourceManagementLayout>
  )
}

function SnippetEditor({ editing, onClose }: { editing: EditingSnippet; onClose: () => void }) {
  const qc = useQueryClient()
  const isCreate = editing.mode === "create"
  const original = editing.mode === "edit" ? editing.original : null
  const [name, setName] = useState(original?.name ?? "")
  const [text, setText] = useState(original?.text ?? "")
  const [category, setCategory] = useState(original?.category ?? "default")

  const createMut = useMutation({
    mutationFn: createPromptSnippet,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["prompts"] })
      onClose()
    },
  })
  const updateMut = useMutation({
    mutationFn: (body: { new_name?: string; new_text?: string; new_category?: string }) => updatePromptSnippet(original!.name, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["prompts"] })
      onClose()
    },
  })

  const saving = createMut.isPending || updateMut.isPending
  const errorMsg = createMut.error?.message || updateMut.error?.message

  function handleSubmit() {
    if (!name.trim() || !text.trim()) return
    if (isCreate) {
      createMut.mutate({ name: name.trim(), text: text.trim(), category: category.trim() || "default" })
      return
    }
    updateMut.mutate({
      new_name: name.trim() !== original!.name ? name.trim() : undefined,
      new_text: text.trim() !== original!.text ? text.trim() : undefined,
      new_category: category.trim() !== original!.category ? category.trim() : undefined,
    })
  }

  return (
    <DetailLayout
      backLabel="返回提示词列表"
      title={isCreate ? "新建提示词片段" : "编辑提示词片段"}
      identifier={isCreate ? undefined : original?.name}
      onBack={onClose}
      actions={
        <>
          {errorMsg && <span className="text-xs text-red-400">{errorMsg}</span>}
          <button type="button" onClick={onClose} className="rounded px-3 py-1.5 text-xs text-slate-400 hover:text-white">
            取消
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving || !name.trim() || !text.trim()}
            className="rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
          >
            {saving ? "保存中" : "保存"}
          </button>
        </>
      }
    >
      <div className="flex h-[calc(100vh-12rem)] min-h-[28rem] flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_14rem]">
          <div>
            <label className="mb-1.5 block text-xs text-slate-500">片段名称</label>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="唯一描述名"
              className="w-full rounded border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-slate-500">分类</label>
            <input
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder="default"
              className="w-full rounded border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <label className="mb-1.5 block text-xs text-slate-500">提示词文本内容</label>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="输入提示词文本内容"
            className="h-[calc(100%-24px)] w-full resize-none rounded border border-white/10 bg-white/5 px-4 py-3 font-mono text-sm leading-6 text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
          />
        </div>
      </div>
    </DetailLayout>
  )
}
