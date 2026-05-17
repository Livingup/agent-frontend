import { create } from "zustand"

/**
 * Chat 页面侧边面板可见性偏好。
 *
 * 用户级布局偏好（独立于 scene/workspace），跨 Tab、跨进程共享，因此使用 localStorage：
 * - 浏览器多个 Tab 之间面板偏好保持一致；Electron 新窗口启动时复用最近一次偏好。
 * - 仅持久化布尔切换状态，不与具体 sceneId 绑定。
 */
const STORAGE_KEY = "spread-ai.layout.panel-visibility"

type StoredState = {
  workspacePanelVisible: boolean
  terminalPanelVisible: boolean
}

type PanelVisibilityStore = StoredState & {
  toggleWorkspacePanel: () => void
  toggleTerminalPanel: () => void
  setWorkspacePanelVisible: (visible: boolean) => void
  setTerminalPanelVisible: (visible: boolean) => void
}

const DEFAULT_STATE: StoredState = {
  workspacePanelVisible: true,
  terminalPanelVisible: true,
}

const initialState = readStoredState()

export const usePanelVisibilityStore = create<PanelVisibilityStore>((set, get) => ({
  ...initialState,
  toggleWorkspacePanel: () => {
    const next = !get().workspacePanelVisible
    set({ workspacePanelVisible: next })
    writeStoredState({ ...get(), workspacePanelVisible: next })
  },
  toggleTerminalPanel: () => {
    const next = !get().terminalPanelVisible
    set({ terminalPanelVisible: next })
    writeStoredState({ ...get(), terminalPanelVisible: next })
  },
  setWorkspacePanelVisible: (visible) => {
    set({ workspacePanelVisible: visible })
    writeStoredState({ ...get(), workspacePanelVisible: visible })
  },
  setTerminalPanelVisible: (visible) => {
    set({ terminalPanelVisible: visible })
    writeStoredState({ ...get(), terminalPanelVisible: visible })
  },
}))

function readStoredState(): StoredState {
  if (typeof window === "undefined") return DEFAULT_STATE
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_STATE
    const parsed = JSON.parse(raw) as Partial<StoredState>
    return {
      workspacePanelVisible: typeof parsed.workspacePanelVisible === "boolean"
        ? parsed.workspacePanelVisible
        : DEFAULT_STATE.workspacePanelVisible,
      terminalPanelVisible: typeof parsed.terminalPanelVisible === "boolean"
        ? parsed.terminalPanelVisible
        : DEFAULT_STATE.terminalPanelVisible,
    }
  } catch {
    return DEFAULT_STATE
  }
}

function writeStoredState(state: StoredState) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      workspacePanelVisible: state.workspacePanelVisible,
      terminalPanelVisible: state.terminalPanelVisible,
    }))
  } catch {
    // localStorage 不可用 / 配额耗尽：吞掉。最坏情况是退化为内存态偏好。
  }
}
