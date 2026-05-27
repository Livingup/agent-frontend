import { useEffect, useState } from "react"
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Loader2 } from "lucide-react"

export type WorkspaceNode = {
  name: string
  path: string
  type: "folder" | "file"
  children?: WorkspaceNode[]
}

export type WorkspaceTreeStatus = "empty" | "loading" | "ready" | "error"

export function WorkspaceTree({
  workspaceName,
  workspacePath,
  nodes,
  status,
  selectedPath,
  error,
  onSelectNode,
}: {
  workspaceName: string | null
  workspacePath: string | null
  nodes: WorkspaceNode[]
  status: WorkspaceTreeStatus
  selectedPath?: string | null
  error?: string | null
  onSelectNode?: (node: WorkspaceNode) => void
}) {
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => collectExpandedPaths(nodes))

  useEffect(() => {
    setExpandedPaths(collectExpandedPaths(nodes))
  }, [nodes])

  const togglePath = (path: string) => {
    setExpandedPaths((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  return (
    <aside className="flex min-h-0 flex-col border-r border-slate-200/80 bg-[#eef2f6] text-slate-900">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="min-w-max px-2 py-3 text-sm">
          <button
            type="button"
            disabled={!workspaceName || !workspacePath}
            onClick={() => {
              if (workspaceName && workspacePath) onSelectNode?.({ name: workspaceName, path: workspacePath, type: "folder", children: nodes })
            }}
            className={[
              "mb-2 flex w-full items-center gap-1 rounded-md px-2 py-1 text-left text-xs font-semibold text-slate-600",
              workspacePath && selectedPath === workspacePath
                ? "bg-slate-200/60 text-slate-700 ring-1 ring-slate-300/40 shadow-none"
                : "hover:bg-slate-200/55 hover:text-slate-800",
            ].join(" ")}
          >
            {status === "loading" ? <Loader2 size={14} className="shrink-0 animate-spin" /> : <FolderOpen size={14} className="shrink-0" />}
            <span className="whitespace-nowrap">{workspaceName ?? "No workspace selected"}</span>
          </button>
          {status === "empty" ? (
            <div className="px-2 py-8 text-xs leading-5 text-slate-500">Open a workspace to initialize the file tree.</div>
          ) : null}
          {status === "loading" ? (
            <div className="px-2 py-8 text-xs leading-5 text-slate-500">Loading workspace tree...</div>
          ) : null}
          {status === "error" ? (
            <div className="px-2 py-8 text-xs leading-5 text-red-700">{error ?? "Failed to initialize workspace tree."}</div>
          ) : null}
          {status === "ready" ? (
            <div className="space-y-0.5">
              {nodes.map((node) => (
                <TreeNode
                  key={node.path}
                  node={node}
                  depth={0}
                  selectedPath={selectedPath ?? null}
                  expandedPaths={expandedPaths}
                  onSelectNode={onSelectNode}
                  onToggle={togglePath}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </aside>
  )
}

function TreeNode({
  node,
  depth,
  selectedPath,
  expandedPaths,
  onSelectNode,
  onToggle,
}: {
  node: WorkspaceNode
  depth: number
  selectedPath: string | null
  expandedPaths: Set<string>
  onSelectNode?: (node: WorkspaceNode) => void
  onToggle: (path: string) => void
}) {
  const isFolder = node.type === "folder"
  const isOpen = isFolder && expandedPaths.has(node.path)
  const isSelected = selectedPath === node.path

  return (
    <div>
      <button
        type="button"
        title={node.path}
        onClick={() => {
          onSelectNode?.(node)
          if (isFolder) onToggle(node.path)
        }}
        className={[
          "flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px]",
          isSelected ? "bg-white/85 text-slate-950 shadow-sm" : "text-slate-600 hover:bg-white/65 hover:text-slate-950",
        ].join(" ")}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        {isFolder ? isOpen ? <ChevronDown size={14} className="shrink-0" /> : <ChevronRight size={14} className="shrink-0" /> : <span className="w-3.5 shrink-0" />}
        {isFolder ? <Folder size={14} className="shrink-0 text-[#4f6f96]" /> : <FileText size={14} className="shrink-0 text-slate-500" />}
        <span className="whitespace-nowrap">{node.name}</span>
      </button>
      {isOpen ? (
        <div>
          {node.children?.map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              expandedPaths={expandedPaths}
              onSelectNode={onSelectNode}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function collectExpandedPaths(nodes: WorkspaceNode[]): Set<string> {
  const paths = new Set<string>()
  const visit = (node: WorkspaceNode) => {
    if (node.type !== "folder") return
    if ((node.children?.length ?? 0) > 0) paths.add(node.path)
    node.children?.forEach(visit)
  }
  nodes.forEach(visit)
  return paths
}
