import { create } from "zustand"

export type TaskNoteDensityMode = "compact" | "expanded"
export type InspectorTab = "timeline" | "task_note"

type TaskNoteUiState = {
  activeTab: InspectorTab
  densityMode: TaskNoteDensityMode
  selectedMissionIdByAgent: Record<string, string | null>
  sectionCollapsed: Record<string, boolean>
  setActiveTab: (tab: InspectorTab) => void
  setDensityMode: (mode: TaskNoteDensityMode) => void
  toggleDensityMode: () => void
  setSelectedMissionId: (agentInstanceId: string, missionId: string | null) => void
  isSectionCollapsed: (key: string, defaultCollapsed?: boolean) => boolean
  toggleSectionCollapsed: (key: string, defaultCollapsed?: boolean) => void
}

export const useTaskNoteUiStore = create<TaskNoteUiState>((set, get) => ({
  activeTab: "timeline",
  densityMode: "compact",
  selectedMissionIdByAgent: {},
  sectionCollapsed: {},

  setActiveTab: (tab) => set({ activeTab: tab }),
  setDensityMode: (mode) => set({ densityMode: mode }),
  toggleDensityMode: () =>
    set((state) => ({
      densityMode: state.densityMode === "compact" ? "expanded" : "compact",
    })),

  setSelectedMissionId: (agentInstanceId, missionId) =>
    set((state) => ({
      selectedMissionIdByAgent: {
        ...state.selectedMissionIdByAgent,
        [agentInstanceId]: missionId,
      },
    })),

  isSectionCollapsed: (key, defaultCollapsed = false) => {
    const custom = get().sectionCollapsed[key]
    return custom !== undefined ? custom : defaultCollapsed
  },

  toggleSectionCollapsed: (key, defaultCollapsed = false) =>
    set((state) => {
      const current =
        state.sectionCollapsed[key] !== undefined
          ? state.sectionCollapsed[key]
          : defaultCollapsed
      return {
        sectionCollapsed: {
          ...state.sectionCollapsed,
          [key]: !current,
        },
      }
    }),
}))
