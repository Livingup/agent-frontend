export type WorkspaceNode = {
  name: string
  path: string
  type: "folder" | "file"
  children?: WorkspaceNode[]
  children_loaded?: boolean
}

export type WorkspaceTreeSnapshot = {
  name: string
  path: string
  children: WorkspaceNode[]
}

export function mergeWorkspaceTreeDirectoryChildren(
  nodes: WorkspaceNode[],
  directoryPath: string,
  children: WorkspaceNode[],
): { nodes: WorkspaceNode[]; updated: boolean } {
  let updated = false
  const nextNodes = nodes.map((node) => {
    if (node.type === "folder" && node.path === directoryPath) {
      updated = true
      return { ...node, children, children_loaded: true }
    }
    if (node.type !== "folder" || !node.children?.length) return node
    const result = mergeWorkspaceTreeDirectoryChildren(node.children, directoryPath, children)
    if (!result.updated) return node
    updated = true
    return { ...node, children: result.nodes }
  })
  return updated ? { nodes: nextNodes, updated: true } : { nodes, updated: false }
}

export function mergeWorkspaceDirectoryChildren(
  workspace: WorkspaceTreeSnapshot,
  directoryPath: string,
  children: WorkspaceNode[],
): WorkspaceTreeSnapshot {
  if (workspace.path === directoryPath) return { ...workspace, children }
  const result = mergeWorkspaceTreeDirectoryChildren(workspace.children, directoryPath, children)
  return result.updated ? { ...workspace, children: result.nodes } : workspace
}
