import { create } from "zustand"

export type InspectorTab = "timeline" | "focus"
type InspectorUiState = {
  activeTab: InspectorTab
  activeTabByAgent: Record<string, InspectorTab>
  setActiveTab: (tab: InspectorTab, agentInstanceId?: string | null) => void
  getActiveTab: (agentInstanceId?: string | null) => InspectorTab
}
export const useInspectorUiStore = create<InspectorUiState>((set, get) => ({
  activeTab: "timeline", activeTabByAgent: {},
  setActiveTab: (tab, agentInstanceId) => set((state) => ({
    activeTab: tab,
    activeTabByAgent: agentInstanceId ? { ...state.activeTabByAgent, [agentInstanceId]: tab } : state.activeTabByAgent,
  })),
  getActiveTab: (agentInstanceId) => agentInstanceId ? get().activeTabByAgent[agentInstanceId] ?? get().activeTab : get().activeTab,
}))
