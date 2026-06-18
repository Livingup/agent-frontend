import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertCircle, FileText, Loader2, Pencil, RefreshCw, Save, XCircle } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import ReactMarkdown from "react-markdown"
import { useBlocker } from "react-router-dom"

import { useSceneUiStore } from "@/features/chat/model/sceneStore"
import {
  listWorkspaceMemory,
  readWorkspaceMemory,
  saveWorkspaceMemory,
  type WorkspaceMemoryEntry,
  type WorkspaceMemoryReadResponse,
  type WorkspaceMemorySaveResponse,
} from "@/features/memory/memoryApi"
import { useMemoryDraftGuardStore } from "@/features/memory/memoryDraftGuard"
import { listAgents, type AgentDefinition } from "@/features/studio/studioApi"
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
import { themeClassNames } from "@/shared/theme/classes"

type EditorMessage = { tone: "info" | "error"; text: string }

export function MemoryPage() {
  const queryClient = useQueryClient()
  const currentWorkspacePath = useSceneUiStore((state) => state.currentWorkspacePath)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [activeGroup, setActiveGroup] = useState<string | null>(null)
  const [activeStatus, setActiveStatus] = useState<string | null>(null)
  const [draftContent, setDraftContent] = useState("")
  const [baselineContent, setBaselineContent] = useState("")
  const [baselineSha256, setBaselineSha256] = useState<string | null>(null)
  const [editorMessage, setEditorMessage] = useState<EditorMessage | null>(null)
  const [editing, setEditing] = useState(false)
  const setMemoryDraftDirty = useMemoryDraftGuardStore((state) => state.setDirty)
  const previousWorkspacePathRef = useRef<string | null>(currentWorkspacePath)

  const memoryListQuery = useQuery({
    queryKey: ["workspace-memory", "list", currentWorkspacePath],
    queryFn: () => listWorkspaceMemory(currentWorkspacePath as string),
    enabled: Boolean(currentWorkspacePath),
  })
  const agentsQuery = useQuery({ queryKey: ["agents"], queryFn: listAgents })

  const entries = memoryListQuery.data?.entries ?? []
  const agentDefinitionsById = useMemo(
    () => new Map((agentsQuery.data ?? []).map((agent) => [agent.agent_id, agent])),
    [agentsQuery.data],
  )
  const agentsLoaded = Boolean(agentsQuery.data)
  const selectedEntry = entries.find((entry) => entry.agent_id === selectedAgentId) ?? null
  const dirty = draftContent !== baselineContent

  useEffect(() => {
    const previousWorkspacePath = previousWorkspacePathRef.current
    if (previousWorkspacePath === currentWorkspacePath) return
    previousWorkspacePathRef.current = currentWorkspacePath
    setSelectedAgentId(null)
    setDraftContent("")
    setBaselineContent("")
    setBaselineSha256(null)
    setEditorMessage(null)
    setSearch("")
    setActiveGroup(null)
    setActiveStatus(null)
    setEditing(false)
  }, [currentWorkspacePath])

  useEffect(() => {
    setMemoryDraftDirty(dirty)
    return () => setMemoryDraftDirty(false)
  }, [dirty, setMemoryDraftDirty])

  useEffect(() => {
    if (!currentWorkspacePath) return
    if (entries.length === 0) {
      if (selectedAgentId) setSelectedAgentId(null)
      return
    }
    if (!selectedAgentId || !entries.some((entry) => entry.agent_id === selectedAgentId)) {
      setSelectedAgentId(entries[0].agent_id)
    }
  }, [currentWorkspacePath, entries, selectedAgentId])

  const memoryContentQuery = useQuery({
    queryKey: ["workspace-memory", "content", currentWorkspacePath, selectedAgentId],
    queryFn: () => readWorkspaceMemory(currentWorkspacePath as string, selectedAgentId as string),
    enabled: Boolean(currentWorkspacePath && selectedAgentId),
  })

  useEffect(() => {
    if (!memoryContentQuery.data) return
    if (dirty && baselineSha256 && memoryContentQuery.data.content_sha256 !== baselineSha256) {
      setEditorMessage({ tone: "error", text: "记忆文件已在外部更新。请复制当前草稿后刷新，再决定如何合并。" })
      return
    }
    if (dirty) return
    setDraftContent(memoryContentQuery.data.content)
    setBaselineContent(memoryContentQuery.data.content)
    setBaselineSha256(memoryContentQuery.data.content_sha256)
    setEditorMessage(null)
  }, [baselineSha256, dirty, memoryContentQuery.data])

  useEffect(() => {
    if (!dirty) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [dirty])

  const navigationBlocker = useBlocker(dirty)
  useEffect(() => {
    if (navigationBlocker.state !== "blocked") return
    if (window.confirm("当前记忆有未保存修改，离开页面会放弃这些修改。是否继续？")) {
      navigationBlocker.proceed()
    } else {
      navigationBlocker.reset()
    }
  }, [navigationBlocker])

  const saveMutation = useMutation({
    mutationFn: ({
      entry,
      content,
      expectedSha256,
    }: {
      entry: WorkspaceMemoryEntry
      content: string
      expectedSha256: string
    }) => saveWorkspaceMemory({
      workspacePath: currentWorkspacePath as string,
      agentId: entry.agent_id,
      content,
      expectedSha256,
    }),
    onSuccess: (next) => {
      queryClient.setQueryData(
        ["workspace-memory", "content", currentWorkspacePath, next.agent_id],
        { ...next, content: draftContent } satisfies WorkspaceMemoryReadResponse,
      )
      queryClient.setQueryData(
        ["workspace-memory", "list", currentWorkspacePath],
        (previous: { entries?: WorkspaceMemoryEntry[] } | undefined) => updateMemoryListCache(previous, next),
      )
      setBaselineContent(draftContent)
      setBaselineSha256(next.content_sha256)
      setEditing(false)
      setEditorMessage({ tone: "info", text: "已保存项目记忆。" })
    },
    onError: (error) => {
      setEditorMessage({ tone: "error", text: getErrorMessage(error, "保存失败。") })
    },
  })

  const filteredEntries = useFilteredEntries(entries, search, activeGroup, activeStatus, agentDefinitionsById, agentsLoaded)
  const hasActiveFiltering = Boolean(search.trim() || activeGroup || activeStatus)
  const listEntries = filteredEntries.length > 0 || hasActiveFiltering ? filteredEntries : entries
  const groupOptions = useMemo(
    () => filterOptionsFromCounts(countBy(entries, (entry) => getMemoryGroup(entry, agentDefinitionsById)), entries.length),
    [agentDefinitionsById, entries],
  )
  const statusOptions = useMemo(
    () => filterOptionsFromCounts(countBy(entries, (entry) => getMemoryStatus(entry, agentDefinitionsById, agentsLoaded)), entries.length),
    [agentDefinitionsById, agentsLoaded, entries],
  )

  const handleSelectEntry = (entry: WorkspaceMemoryEntry) => {
    if (entry.agent_id === selectedAgentId) return
    if (dirty && !window.confirm("当前记忆有未保存修改，切换 Agent 会放弃这些修改。是否继续？")) return
    setSelectedAgentId(entry.agent_id)
    setEditing(false)
    setEditorMessage(null)
  }

  const handleBackToList = () => {
    if (dirty && !window.confirm("当前记忆有未保存修改，返回列表会放弃这些修改。是否继续？")) return
    setSelectedAgentId(null)
    setEditing(false)
    setEditorMessage(null)
  }

  const handleRefresh = () => {
    if (dirty && !window.confirm("当前记忆有未保存修改，刷新会放弃这些修改。是否继续？")) return
    void queryClient.invalidateQueries({ queryKey: ["workspace-memory", "list", currentWorkspacePath] })
    if (selectedAgentId) {
      void queryClient.invalidateQueries({ queryKey: ["workspace-memory", "content", currentWorkspacePath, selectedAgentId] })
    }
    setEditing(false)
  }

  const handleDiscard = () => {
    setDraftContent(baselineContent)
    setEditing(false)
    setEditorMessage(null)
  }

  const handleSave = () => {
    if (!selectedEntry || !baselineSha256) return
    saveMutation.mutate({ entry: selectedEntry, content: draftContent, expectedSha256: baselineSha256 })
  }

  if (!currentWorkspacePath) {
    return <NoProjectMemoryState />
  }

  if (selectedEntry) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-app-bg text-app-primary">
        <AdaptiveResourceLayout
          list={
            <GroupedCompactResourceList
              items={listEntries}
              selectedKey={selectedEntry.agent_id}
              onSelect={handleSelectEntry}
              getKey={(entry) => entry.agent_id}
              getTitle={(entry) => getMemoryTitle(entry, agentDefinitionsById)}
              getGroup={(entry) => getMemoryGroup(entry, agentDefinitionsById)}
              onBack={handleBackToList}
            />
          }
          detail={
            <MemoryDetailView
              entry={selectedEntry}
              content={memoryContentQuery.data ?? null}
              loading={memoryContentQuery.isLoading}
              error={memoryContentQuery.error}
              draftContent={draftContent}
              onDraftChange={(next) => {
                setDraftContent(next)
                if (editorMessage) setEditorMessage(null)
              }}
              dirty={dirty}
              editing={editing}
              saving={saveMutation.isPending}
              message={editorMessage}
              agentDefinition={agentDefinitionsById.get(selectedEntry.agent_id) ?? null}
              agentsLoaded={agentsLoaded}
              onEdit={() => setEditing(true)}
              onSave={handleSave}
              onDiscard={handleDiscard}
              onRefresh={handleRefresh}
            />
          }
        />
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-app-bg text-app-primary">
      <ResourceManagementLayout
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="搜索 Agent ID / memory 路径 / 摘要..."
        primaryFilters={groupOptions}
        activePrimary={activeGroup}
        onPrimaryChange={setActiveGroup}
        secondaryFilters={statusOptions}
        activeSecondary={activeStatus}
        onSecondaryChange={setActiveStatus}
        action={
          <button type="button" onClick={handleRefresh} className={`${themeClassNames.button.secondary} gap-1.5`}>
            <RefreshCw size={14} className={memoryListQuery.isFetching ? "animate-spin" : ""} />
            刷新
          </button>
        }
      >
        <MemoryWarning />
        <StatusText
          isLoading={memoryListQuery.isLoading}
          error={memoryListQuery.error}
          empty={!memoryListQuery.isLoading && !memoryListQuery.error && entries.length > 0 && filteredEntries.length === 0}
        />
        {!memoryListQuery.isLoading && !memoryListQuery.error && entries.length === 0 ? (
          <EmptyMemoryState memoryRootExists={memoryListQuery.data?.memory_root_exists ?? false} />
        ) : null}
        {filteredEntries.length > 0 ? (
          <ResourceGrid>
            {filteredEntries.map((entry) => (
              <ResourceCard
                key={entry.key}
                title={getMemoryTitle(entry, agentDefinitionsById)}
                identifier={<span>{entry.agent_id} · {entry.relative_path}</span>}
                description={getMemorySummary(entry, agentDefinitionsById)}
                badges={
                  <>
                    <span className={themeClassNames.badge.neutral}>{getMemoryGroup(entry, agentDefinitionsById)}</span>
                    <span className={getMemoryStatusBadgeClass(getMemoryStatus(entry, agentDefinitionsById, agentsLoaded))}>
                      {getMemoryStatus(entry, agentDefinitionsById, agentsLoaded)}
                    </span>
                    <span className="text-[10px] text-app-muted">{formatBytes(entry.size_bytes)}</span>
                    <span className="text-[10px] text-app-muted">{formatTimestamp(entry.modified_at)}</span>
                  </>
                }
                onClick={() => setSelectedAgentId(entry.agent_id)}
              />
            ))}
          </ResourceGrid>
        ) : null}
      </ResourceManagementLayout>
    </div>
  )
}

function MemoryDetailView({
  entry,
  content,
  loading,
  error,
  draftContent,
  onDraftChange,
  dirty,
  editing,
  saving,
  message,
  agentDefinition,
  agentsLoaded,
  onEdit,
  onSave,
  onDiscard,
  onRefresh,
}: {
  entry: WorkspaceMemoryEntry
  content: WorkspaceMemoryReadResponse | null
  loading: boolean
  error: unknown
  draftContent: string
  onDraftChange: (value: string) => void
  dirty: boolean
  editing: boolean
  saving: boolean
  message: EditorMessage | null
  agentDefinition: AgentDefinition | null
  agentsLoaded: boolean
  onEdit: () => void
  onSave: () => void
  onDiscard: () => void
  onRefresh: () => void
}) {
  const syncedStatus = getMemoryStatusFromDefinition(agentDefinition, agentsLoaded)
  const statusBadge = dirty ? (
    <span className={themeClassNames.badge.warning}>未保存</span>
  ) : (
    <span className={getMemoryStatusBadgeClass(syncedStatus)}>{syncedStatus}</span>
  )

  return (
    <DetailLayout
      title={getMemoryTitleFromDefinition(entry, agentDefinition)}
      identifier={entry.relative_path}
      titleMeta={statusBadge}
      actions={
        <>
          <button type="button" onClick={onEdit} disabled={editing || saving || loading || Boolean(error)} className={`${themeClassNames.button.secondary} gap-1.5`}>
            <Pencil size={14} />
            编辑
          </button>
          <button type="button" onClick={onRefresh} disabled={saving} className={`${themeClassNames.button.secondary} gap-1.5`}>
            <RefreshCw size={14} />
            刷新
          </button>
          <button type="button" onClick={onDiscard} disabled={!dirty || saving} className={themeClassNames.button.ghost}>
            <XCircle size={14} className="mr-1" />
            放弃
          </button>
          <button type="button" onClick={onSave} disabled={!dirty || saving || loading} className={`${themeClassNames.button.primary} gap-1.5`}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            保存
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <MemoryWarning />
        <div className="grid grid-cols-2 gap-x-8 gap-y-3 rounded-lg border border-app-border/80 bg-app-surface/70 p-4 text-xs lg:grid-cols-4">
          <MetaField label="Agent ID" value={entry.agent_id} />
          <MetaField label="显示名" value={agentDefinition?.name ?? entry.agent_id} />
          <MetaField label="分组" value={agentDefinition?.group ?? getAgentGroup(entry.agent_id)} />
          <MetaField label="状态" value={dirty ? "未保存" : syncedStatus} />
          <MetaField label="大小" value={formatBytes(content?.size_bytes ?? entry.size_bytes)} />
          <MetaField label="更新时间" value={formatTimestamp(content?.modified_at ?? entry.modified_at)} />
          <div className="col-span-2 lg:col-span-4">
            <MetaField label="路径" value={entry.relative_path} mono />
          </div>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-app-secondary">
            <Loader2 size={16} className="animate-spin" />
            正在加载记忆内容…
          </div>
        ) : null}
        {error ? (
          <div className={themeClassNames.state.dangerAlert}>
            <AlertCircle size={14} className="mr-1 inline" />
            {getErrorMessage(error, "读取记忆失败。")}
          </div>
        ) : null}
        {message ? (
          <div className={message.tone === "error" ? themeClassNames.state.dangerAlert : "rounded border border-app-border bg-app-selected/50 px-3 py-2 text-xs text-app-secondary"}>
            {message.text}
          </div>
        ) : null}
        <div className="grid min-h-[28rem] grid-cols-1 gap-4 xl:grid-cols-2">
          <section className="flex min-h-0 flex-col">
            <div className="mb-2 text-xs font-medium text-app-muted">Markdown 原文</div>
            <textarea
              value={draftContent}
              onChange={(event) => onDraftChange(event.target.value)}
              disabled={!editing || loading || Boolean(error)}
              spellCheck={false}
              className={`${themeClassNames.form.textarea} min-h-[28rem] flex-1 resize-none p-3 font-mono text-xs leading-relaxed`}
            />
          </section>
          <section className="flex min-h-0 flex-col">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs font-medium text-app-muted">
              <span>预览</span>
              {content ? <span className="font-mono text-[10px] text-app-subtle">{content.content_sha256.slice(0, 12)}</span> : null}
            </div>
            <div className="min-h-[28rem] flex-1 overflow-auto rounded-lg border border-app-border bg-app-surface/80 p-4">
              {draftContent.trim() ? (
                <div className="prose prose-invert max-w-none text-sm leading-relaxed text-app-secondary [&_a]:text-app-accent [&_a]:no-underline hover:[&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-app-border-strong [&_blockquote]:pl-4 [&_code]:rounded [&_code]:bg-app-surface-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-xs [&_h1]:text-lg [&_h1]:font-semibold [&_h1]:text-app-primary [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-app-primary [&_h3]:text-sm [&_h3]:font-medium [&_h3]:text-app-primary [&_hr]:border-app-border/80 [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_pre]:rounded-lg [&_pre]:bg-app-surface-muted [&_pre]:p-4 [&_pre]:text-xs [&_table]:text-xs [&_td]:px-3 [&_td]:py-1.5 [&_th]:border-b [&_th]:border-app-border/80 [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5">
                  <ReactMarkdown>{draftContent}</ReactMarkdown>
                </div>
              ) : (
                <div className="text-sm text-app-muted">当前记忆为空。</div>
              )}
            </div>
          </section>
        </div>
      </div>
    </DetailLayout>
  )
}

function NoProjectMemoryState() {
  return (
    <div className="flex h-full items-center justify-center bg-app-bg px-6 text-center text-app-secondary">
      <div className="max-w-md rounded-2xl border border-app-border/80 bg-app-surface/85 p-6 shadow-card">
        <FileText size={24} className="mx-auto mb-3 text-app-muted" />
        <h1 className="text-lg font-semibold text-app-primary">打开项目后查看 Memory</h1>
        <p className="mt-2 text-sm leading-relaxed text-app-secondary">
          Memory 页面只读取当前打开项目根目录下的 <code className="font-mono text-xs">.spread-ai/memory</code>。请先在 Chat 中打开项目。
        </p>
      </div>
    </div>
  )
}

function EmptyMemoryState({ memoryRootExists }: { memoryRootExists: boolean }) {
  return (
    <div className="rounded-lg border border-dashed border-app-border p-5 text-sm text-app-muted">
      {memoryRootExists ? "当前项目暂无可编辑的 Agent memory.md。" : "当前项目暂无 .spread-ai/memory 目录。"}
    </div>
  )
}

function MemoryWarning() {
  return (
    <div className="rounded-xl border border-app-warning-border bg-app-warning-surface px-4 py-3 text-xs leading-relaxed text-app-warning">
      这是 Agent 长期项目记忆，会影响后续 Agent 在当前项目中的行为。请谨慎修改；保存时会用 SHA256 做并发校验，避免静默覆盖外部更新。
    </div>
  )
}

function MetaField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-app-muted">{label}</dt>
      <dd className={`mt-0.5 break-all text-app-secondary ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  )
}

function useFilteredEntries(
  entries: WorkspaceMemoryEntry[],
  search: string,
  activeGroup: string | null,
  activeStatus: string | null,
  agentDefinitionsById: Map<string, AgentDefinition>,
  agentsLoaded: boolean,
 ) {
  return useMemo(
    () => entries.filter((entry) => {
      const group = getMemoryGroup(entry, agentDefinitionsById)
      const status = getMemoryStatus(entry, agentDefinitionsById, agentsLoaded)
      if (activeGroup && group !== activeGroup) return false
      if (activeStatus && status !== activeStatus) return false
      return matchesQuery(
        [entry.agent_id, entry.relative_path, group, status, getMemoryTitle(entry, agentDefinitionsById), getMemorySummary(entry, agentDefinitionsById)],
        search,
      )
    }),
    [activeGroup, activeStatus, agentDefinitionsById, agentsLoaded, entries, search],
  )
}

function updateMemoryListCache(
  previous: { workspace_path?: string; memory_root_exists?: boolean; entries?: WorkspaceMemoryEntry[] } | undefined,
  saved: WorkspaceMemorySaveResponse,
 ) {
  if (!previous?.entries) return previous
  return {
    ...previous,
    memory_root_exists: true,
    entries: previous.entries.map((entry) => (entry.agent_id === saved.agent_id ? saved : entry)),
  }
}

function getAgentGroup(agentId: string) {
  const separatorIndex = agentId.indexOf("-")
  return separatorIndex > 0 ? agentId.slice(0, separatorIndex) : "default"
}

function getMemoryTitle(entry: WorkspaceMemoryEntry, agentDefinitionsById: Map<string, AgentDefinition>) {
  return getMemoryTitleFromDefinition(entry, agentDefinitionsById.get(entry.agent_id) ?? null)
}

function getMemoryTitleFromDefinition(entry: WorkspaceMemoryEntry, agentDefinition: AgentDefinition | null) {
  return agentDefinition?.name?.trim() || entry.agent_id
}

function getMemoryGroup(entry: WorkspaceMemoryEntry, agentDefinitionsById: Map<string, AgentDefinition>) {
  return agentDefinitionsById.get(entry.agent_id)?.group || getAgentGroup(entry.agent_id)
}

function getMemoryStatus(entry: WorkspaceMemoryEntry, agentDefinitionsById: Map<string, AgentDefinition>, agentsLoaded: boolean) {
  return getMemoryStatusFromDefinition(agentDefinitionsById.get(entry.agent_id) ?? null, agentsLoaded)
}

function getMemoryStatusFromDefinition(agentDefinition: AgentDefinition | null, agentsLoaded: boolean) {
  if (agentDefinition?.disabled) return "Agent 已禁用 / 可编辑"
  if (agentsLoaded && !agentDefinition) return "未注册 / 可编辑"
  return "已同步 / 可编辑"
}

function getMemoryStatusBadgeClass(status: string) {
  if (status.startsWith("Agent 已禁用")) return themeClassNames.badge.warning
  if (status.startsWith("未注册")) return themeClassNames.badge.neutral
  return themeClassNames.badge.success
}

function getMemorySummary(entry: WorkspaceMemoryEntry, agentDefinitionsById: Map<string, AgentDefinition>) {
  const summary = entry.summary?.trim()
  if (summary) return summary
  const agentDefinition = agentDefinitionsById.get(entry.agent_id)
  if (agentDefinition?.description?.trim()) return agentDefinition.description
  return `${getMemoryTitle(entry, agentDefinitionsById)} 的项目记忆文件，可手动编辑并保存 Markdown 原文。`
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatTimestamp(timestamp: number) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "未知"
  return new Date(timestamp * 1000).toLocaleString()
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}
