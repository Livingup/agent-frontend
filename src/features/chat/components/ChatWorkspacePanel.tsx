import { WorkspaceTree } from "@/features/chat/components/WorkspaceTree"
import type { ChatPageController } from "@/features/chat/components/chatViewTypes"
import type { WorkspaceNode } from "@/features/chat/model/workspaceTree"

const EMPTY_WORKSPACE_NODES: WorkspaceNode[] = []

export function ChatWorkspacePanel({
  controller,
  allowSystemOpen = false,
  onCopyPaths,
}: {
  controller: ChatPageController
  allowSystemOpen?: boolean
  onCopyPaths?: (paths: string[]) => void
}) {
  const {
    currentWorkspace,
    directoryLoadErrors,
    loadingDirectoryPaths,
    selectedPath,
    workspace,
    workspaceMutation,
    workspaceTreeStatus,
  } = controller
  return (
    <WorkspaceTree
      workspaceName={workspace?.name ?? currentWorkspace?.name ?? null}
      workspacePath={workspace?.path ?? currentWorkspace?.path ?? null}
      nodes={workspace?.children ?? EMPTY_WORKSPACE_NODES}
      status={workspaceTreeStatus}
      selectedPath={selectedPath}
      error={workspaceMutation.error instanceof Error ? workspaceMutation.error.message : null}
      isRefreshing={workspaceMutation.isPending && Boolean(workspace)}
      loadingDirectoryPaths={loadingDirectoryPaths}
      directoryLoadErrors={directoryLoadErrors}
      onRefresh={() => controller.refreshWorkspaceTree(workspace?.path ?? currentWorkspace?.path ?? null)}
      onSelectNode={(node) => controller.setSelectedPath(node.path)}
      onLoadDirectory={controller.loadWorkspaceDirectory}
      onOpenNode={allowSystemOpen && controller.canOpenWorkspacePathWithSystem ? controller.openWorkspaceNodeWithSystem : undefined}
      onCopyPaths={onCopyPaths}
    />
  )
}
