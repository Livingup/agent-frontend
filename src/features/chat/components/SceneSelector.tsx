import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, MessageSquarePlus, Sparkles } from "lucide-react"
import { useState } from "react"

import { createScene, deleteScene, listScenesByProject, type Project, type Scene } from "@/features/chat/api/sceneApi"

const SCENE_LIST_KEY = (projectId: string) => ["chat", "scenes", projectId] as const

export function SceneSelector({
  project,
  isCreatingAgent,
  onSelect,
}: {
  project: Project
  isCreatingAgent: boolean
  onSelect: (scene: Scene) => void
}) {
  const queryClient = useQueryClient()
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [newSceneName, setNewSceneName] = useState("")
  const [newSceneDescription, setNewSceneDescription] = useState("")

  const scenesQuery = useQuery({
    queryKey: SCENE_LIST_KEY(project.project_id),
    queryFn: () => listScenesByProject(project.project_id),
  })

  const createSceneMutation = useMutation({
    mutationFn: () =>
      createScene({
        project_id: project.project_id,
        name: newSceneName.trim() || "新对话",
        description: newSceneDescription.trim(),
      }),
    onSuccess: (scene) => {
      setShowCreateForm(false)
      setNewSceneName("")
      setNewSceneDescription("")
      queryClient.setQueryData<Scene[]>(SCENE_LIST_KEY(project.project_id), (current) => {
        if (!current) return [scene]
        return [scene, ...current]
      })
      onSelect(scene)
    },
  })

  const deleteSceneMutation = useMutation({
    mutationFn: (sceneId: string) => deleteScene(sceneId),
    onSuccess: (_, sceneId) => {
      queryClient.setQueryData<Scene[]>(SCENE_LIST_KEY(project.project_id), (current) =>
        current ? current.filter((scene) => scene.scene_id !== sceneId) : current,
      )
    },
  })

  const scenes = scenesQuery.data ?? []
  const isLoading = scenesQuery.isLoading
  const isCreating = createSceneMutation.isPending
  const error =
    scenesQuery.error instanceof Error
      ? scenesQuery.error.message
      : createSceneMutation.error instanceof Error
        ? createSceneMutation.error.message
        : null

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-3xl rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-stone-900 text-white">
              <Sparkles size={20} />
            </div>
            <div>
              <div className="text-base font-semibold text-stone-950">选择对话场景</div>
              <div className="mt-1 text-sm text-stone-500">
                项目 {project.name} · {project.workspace_path}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateForm((value) => !value)}
            disabled={isCreatingAgent}
            className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-800 hover:border-stone-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <MessageSquarePlus size={16} />
            新建对话
          </button>
        </div>

        {showCreateForm ? (
          <div className="mt-5 rounded-xl border border-stone-300 bg-stone-50 p-4">
            <label className="block text-xs font-medium text-stone-600">
              对话名称
              <input
                value={newSceneName}
                onChange={(event) => setNewSceneName(event.target.value)}
                placeholder="例如：登录流程重构"
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-stone-500"
                autoFocus
              />
            </label>
            <label className="mt-3 block text-xs font-medium text-stone-600">
              说明（可选）
              <textarea
                value={newSceneDescription}
                onChange={(event) => setNewSceneDescription(event.target.value)}
                rows={2}
                placeholder="对该对话的目标做一句话描述。"
                className="mt-1 w-full resize-none rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-stone-500"
              />
            </label>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-500"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => createSceneMutation.mutate()}
                disabled={isCreating}
                className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300"
              >
                {isCreating ? <Loader2 size={14} className="animate-spin" /> : <MessageSquarePlus size={14} />}
                创建并打开
              </button>
            </div>
          </div>
        ) : null}

        <div className="mt-5">
          {isLoading ? (
            <div className="flex items-center gap-2 text-sm text-stone-500">
              <Loader2 size={16} className="animate-spin" />
              正在读取对话场景...
            </div>
          ) : scenes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 bg-white/70 p-6 text-center text-sm text-stone-500">
              当前项目下还没有对话场景，点击右上角“新建对话”开始第一个对话。
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {scenes.map((scene) => (
                <li
                  key={scene.scene_id}
                  className="group relative flex flex-col gap-2 rounded-xl border border-stone-300 bg-white p-4 transition hover:border-stone-500"
                >
                  <button
                    type="button"
                    onClick={() => onSelect(scene)}
                    disabled={isCreatingAgent}
                    className="flex flex-col items-start gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <div className="text-sm font-semibold text-stone-950">{scene.name}</div>
                    <div className="text-[11px] text-stone-500">
                      最近活动 {new Date(scene.last_active_at).toLocaleString()}
                    </div>
                    {scene.description ? (
                      <div className="line-clamp-2 text-xs leading-5 text-stone-600">{scene.description}</div>
                    ) : null}
                    <div className="text-[11px] text-stone-400">
                      ID {scene.scene_id} · 状态 {scene.status}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      if (window.confirm(`删除对话场景 "${scene.name}"？相关消息历史不会被清除。`)) {
                        deleteSceneMutation.mutate(scene.scene_id)
                      }
                    }}
                    className="absolute right-3 top-3 hidden rounded-md border border-stone-300 bg-white px-2 py-0.5 text-[10px] text-stone-500 hover:border-red-400 hover:text-red-600 group-hover:block"
                  >
                    删除
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error ? <div className="mt-4 text-sm text-red-700">{error}</div> : null}
      </div>
    </div>
  )
}
