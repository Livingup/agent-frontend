import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Loader2 } from "lucide-react"

export type WorkspaceNode = {
  name: string
  type: "folder" | "file"
  children?: WorkspaceNode[]
}

export type WorkspaceTreeStatus = "empty" | "loading" | "ready" | "error"

export function WorkspaceTree({
  workspaceName,
  nodes,
  status,
  error,
}: {
  workspaceName: string | null
  nodes: WorkspaceNode[]
  status: WorkspaceTreeStatus
  error?: string | null
}) {
  return (
    <aside className="flex min-h-0 flex-col border-r border-stone-300/80 bg-[#eee8dd] text-stone-900">
      <div className="min-h-0 flex-1 overflow-auto px-2 py-3 text-sm">
        <div className="mb-2 flex items-center gap-1 px-2 text-xs font-semibold text-stone-600">
          {status === "loading" ? <Loader2 size={14} className="animate-spin" /> : <FolderOpen size={14} />}
          <span className="truncate">{workspaceName ?? "未选择工作目录"}</span>
        </div>
        {status === "empty" ? (
          <div className="px-2 py-8 text-xs leading-5 text-stone-500">选择工作目录后初始化目录树。</div>
        ) : null}
        {status === "loading" ? (
          <div className="px-2 py-8 text-xs leading-5 text-stone-500">正在读取目录树…</div>
        ) : null}
        {status === "error" ? (
          <div className="px-2 py-8 text-xs leading-5 text-red-700">{error ?? "目录树初始化失败。"}</div>
        ) : null}
        {status === "ready" ? (
          <div className="space-y-0.5">
            {nodes.map((node) => (
              <TreeNode key={node.name} node={node} depth={0} />
            ))}
          </div>
        ) : null}
      </div>
    </aside>
  )
}

function TreeNode({ node, depth }: { node: WorkspaceNode; depth: number }) {
  const isFolder = node.type === "folder"
  const isOpen = isFolder && (node.children?.length ?? 0) > 0

  return (
    <div>
      <div
        className={[
          "flex h-7 items-center gap-1.5 rounded-md pr-2 text-[13px]",
          "text-stone-700 hover:bg-stone-200/70",
        ].join(" ")}
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        {isFolder ? isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : <span className="w-3.5" />}
        {isFolder ? <Folder size={14} className="text-amber-600" /> : <FileText size={14} className="text-stone-500" />}
        <span className="truncate">{node.name}</span>
      </div>
      {isOpen ? (
        <div>
          {node.children?.map((child) => (
            <TreeNode key={`${node.name}/${child.name}`} node={child} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
