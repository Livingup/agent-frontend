import { create } from "zustand"

import type { Project } from "@/features/chat/api/sceneApi"

/**
 * 项目（Scene 模块的 Project）UI 状态。
 *
 * 本仓库不缓存 Scene 列表（由 react-query 管理），也不缓存当前活动场景
 * （由 chatStore.activeSceneId 管理），仅存放当前打开的项目元信息。
 */
type SceneUiStore = {
  currentProject: Project | null
  setCurrentProject: (project: Project | null) => void
  resetProject: () => void
}

export const useSceneUiStore = create<SceneUiStore>((set) => ({
  currentProject: null,
  setCurrentProject: (project) => set({ currentProject: project }),
  resetProject: () => set({ currentProject: null }),
}))
