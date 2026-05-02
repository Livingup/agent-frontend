import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen } from "lucide-react"

const workspaceTree: WorkspaceNode[] = [
  {
    name: ".agent",
    type: "folder",
    children: [
      {
        name: "agents",
        type: "folder",
        children: [
          { name: "research_assistant.agent", type: "file", active: true },
          { name: "data_analyst.agent", type: "file" },
          { name: "writer.agent", type: "file" },
        ],
      },
      {
        name: "skills",
        type: "folder",
        children: [
          { name: "search_skill.yaml", type: "file" },
          { name: "code_interpreter.yaml", type: "file" },
          { name: "file_reader.yaml", type: "file" },
        ],
      },
      {
        name: "prompts",
        type: "folder",
        children: [
          { name: "system_prompt.tpl", type: "file" },
          { name: "summary_prompt.tpl", type: "file" },
        ],
      },
      { name: "mcp", type: "folder", children: [] },
      { name: "tools", type: "folder", children: [] },
    ],
  },
  { name: "docs", type: "folder", children: [] },
  { name: "data", type: "folder", children: [] },
  { name: "README.md", type: "file" },
  { name: "requirements.txt", type: "file" },
  { name: "environment.yml", type: "file" },
  { name: ".gitignore", type: "file" },
]

type WorkspaceNode = {
  name: string
  type: "folder" | "file"
  active?: boolean
  children?: WorkspaceNode[]
}

export function WorkspaceTree() {
  return (
    <aside className="flex min-h-0 flex-col border-r border-stone-300/80 bg-[#eee8dd] text-stone-900">
      <div className="min-h-0 flex-1 overflow-auto px-2 py-3 text-sm">
        <div className="mb-2 flex items-center gap-1 px-2 text-xs font-semibold text-stone-600">
          <ChevronDown size={14} />
          workspace-demo
        </div>
        <div className="space-y-0.5">
          {workspaceTree.map((node) => (
            <TreeNode key={node.name} node={node} depth={0} />
          ))}
        </div>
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
          node.active ? "bg-stone-300/80 text-stone-950" : "text-stone-700 hover:bg-stone-200/70",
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
