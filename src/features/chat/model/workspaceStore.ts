import { create } from "zustand"

export type WorkspaceSummary = {
  name: string
  path: string
}

type WorkspaceUiStore = {
  currentWorkspace: WorkspaceSummary | null
  selectedPath: string | null
  setCurrentWorkspace: (workspace: WorkspaceSummary) => void
  setSelectedPath: (path: string | null) => void
  resetWorkspace: () => void
}

const STORAGE_KEY = "spread-ai.chat.workspace"

export const useWorkspaceUiStore = create<WorkspaceUiStore>((set) => ({
  currentWorkspace: readStoredWorkspace(),
  selectedPath: readStoredWorkspace()?.path ?? null,
  setCurrentWorkspace: (workspace) => {
    writeStoredWorkspace(workspace)
    set({ currentWorkspace: workspace, selectedPath: workspace.path })
  },
  setSelectedPath: (path) => set({ selectedPath: path }),
  resetWorkspace: () => {
    if (typeof window !== "undefined") window.localStorage.removeItem(STORAGE_KEY)
    set({ currentWorkspace: null, selectedPath: null })
  },
}))

function readStoredWorkspace(): WorkspaceSummary | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<WorkspaceSummary>
    if (typeof value.name !== "string" || typeof value.path !== "string") return null
    return { name: value.name, path: value.path }
  } catch {
    return null
  }
}

function writeStoredWorkspace(workspace: WorkspaceSummary) {
  if (typeof window === "undefined") return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace))
}
