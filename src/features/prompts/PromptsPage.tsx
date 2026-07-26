import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus, Trash2 } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import {
  createPromptSnippet,
  deletePromptSnippet,
  listPromptSnippets,
  updatePromptSnippet,
  type PromptSnippet,
} from "@/features/studio/studioApi"
import {
  AdaptiveResourceLayout,
  DetailLayout,
  GroupedCompactResourceList,
  ResourceCard,
  ResourceGrid,
  ResourceManagementLayout,
  StatusText,
  countBy,
  filterOptionsFromCounts,
  matchesQuery,
} from "@/shared/components/ResourceManagement"
import { useAppConfirm, useAppNotification } from "@/shared/interaction/AppInteractionProvider"

type EditingSnippet = { mode: "create" } | { mode: "edit"; original: PromptSnippet }

export function PromptsPage() {
  const qc = useQueryClient()
  const confirm = useAppConfirm()
  const { notify } = useAppNotification()
  const deletePromptClaimRef = useRef<string | null>(null)
  const interactionOwnerMountedRef = useRef(true)
  useEffect(() => {
    interactionOwnerMountedRef.current = true
    return () => {
      interactionOwnerMountedRef.current = false
    }
  }, [])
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
    onSettled: (_data, _error, name) => {
      if (deletePromptClaimRef.current === name) deletePromptClaimRef.current = null
    },
  })
  const promptInteractionStateRef = useRef({ editing, snippets, deletePending: deleteMut.isPending })
  promptInteractionStateRef.current = { editing, snippets, deletePending: deleteMut.isPending }

  const requestDeletePrompt = async (snippet: PromptSnippet) => {
    const target = {
      resource: "prompt-snippet" as const,
      name: snippet.name,
      displayName: snippet.name,
      category: snippet.category || "default",
      deletable: true,
    }
    if (deleteMut.isPending || deletePromptClaimRef.current !== null) return
    deletePromptClaimRef.current = target.name
    let mutationStarted = false
    try {
      const confirmed = await confirm({
        title: "删除提示词片段",
        description: `确认删除提示词片段「${target.displayName}」？`,
        confirmLabel: "删除片段",
        cancelLabel: "取消",
        tone: "danger",
      })
      if (!confirmed) return
      const latest = promptInteractionStateRef.current
      const latestSnippet = latest.snippets.find((item) => item.name === target.name)
      if (!interactionOwnerMountedRef.current || latest.editing !== null || latest.deletePending || !latestSnippet) {
        notify({
          title: "未删除提示词片段",
          message: "确认期间提示词列表、当前详情或删除任务状态已变化，请重新操作。",
          tone: "warning",
        })
        return
      }
      deleteMut.mutate(target.name)
      mutationStarted = true
    } finally {
      if (!mutationStarted && deletePromptClaimRef.current === target.name) deletePromptClaimRef.current = null
    }
  }

  if (editing) {
    const selectedKey = editing.mode === "edit" ? editing.original.name : "__create"
    return (
      <AdaptiveResourceLayout
        list={
          <GroupedCompactResourceList
            items={filtered}
            selectedKey={selectedKey}
            onSelect={(snippet) => setEditing({ mode: "edit", original: snippet })}
            getKey={(snippet) => snippet.name}
            getTitle={(snippet) => snippet.name}
            getGroup={(snippet) => snippet.category || "default"}
            onBack={() => setEditing(null)}
          />
        }
        detail={<SnippetEditor key={selectedKey} editing={editing} onClose={() => setEditing(null)} />}
      />
    )
  }

  return (
    <ResourceManagementLayout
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
        {filtered.map((snippet) => {
          const text = snippet.text ?? ""
          return (
            <ResourceCard
              key={snippet.name}
              title={snippet.name}
              identifier={snippet.category || "default"}
              description={text}
              actions={<span className="text-xs text-app-secondary">{text.length} 字</span>}
              badges={
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation()
                    void requestDeletePrompt(snippet)
                  }}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                >
                  <Trash2 size={12} />
                  删除
                </button>
              }
              onClick={() => setEditing({ mode: "edit", original: snippet })}
            />
          )
        })}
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
      identifier={isCreate ? undefined : original?.name}
      actions={
        <>
          {errorMsg && <span className="text-xs text-red-400">{errorMsg}</span>}
          <button type="button" onClick={onClose} className="rounded px-3 py-1.5 text-xs text-app-secondary hover:text-app-primary">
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
            <label className="mb-1.5 block text-xs text-app-muted">片段名称</label>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="唯一描述名"
              className="w-full rounded border border-app-border/80 bg-app-surface/70 px-3 py-2 text-sm text-app-primary outline-none placeholder:text-app-subtle focus:border-app-border-strong"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-app-muted">分类</label>
            <input
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder="default"
              className="w-full rounded border border-app-border/80 bg-app-surface/70 px-3 py-2 text-sm text-app-primary outline-none placeholder:text-app-subtle focus:border-app-border-strong"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <label className="mb-1.5 block text-xs text-app-muted">提示词文本内容</label>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="输入提示词文本内容"
            className="h-[calc(100%-24px)] w-full resize-none rounded border border-app-border/80 bg-app-surface/70 px-4 py-3 font-mono text-sm leading-6 text-app-primary outline-none placeholder:text-app-subtle focus:border-app-border-strong"
          />
        </div>
      </div>
    </DetailLayout>
  )
}
