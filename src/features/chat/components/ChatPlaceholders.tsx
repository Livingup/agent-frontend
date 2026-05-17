import { FolderOpen, Loader2, RefreshCcw } from "lucide-react"

/**
 * Chat 工作台主区域在「workspace 未选 / project 未加载 / scene 未连接」三种空态下
 * 的占位 UI 集合。三者结构相似（卡片 + loading/error/idle 状态），合并到一个文件
 * 以减少文件数。
 */

export function WorkspacePicker({
  value,
  onChange,
  isLoading,
  error,
  onOpen,
}: {
  value: string
  onChange: (value: string) => void
  isLoading: boolean
  error: string | null
  onOpen: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-xl rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-stone-900 text-white">
            <FolderOpen size={20} />
          </div>
          <div>
            <div className="text-base font-semibold text-stone-950">Open workspace</div>
            <div className="mt-1 text-sm text-stone-500">Enter a project path accessible by the backend service.</div>
          </div>
        </div>
        <div className="mt-5 flex gap-2">
          <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onOpen()
            }}
            className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-stone-500"
            placeholder="Example: G:\\project\\AgentRuntime"
          />
          <button
            onClick={onOpen}
            disabled={isLoading || !value.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300"
          >
            {isLoading ? <Loader2 size={16} className="animate-spin" /> : <FolderOpen size={16} />}
            Open
          </button>
        </div>
        {error ? <div className="mt-3 text-sm text-red-700">{error}</div> : null}
      </div>
    </div>
  )
}

export function ProjectLoadingPlaceholder({
  workspacePath,
  isLoading,
  error,
  onRetry,
}: {
  workspacePath: string
  isLoading: boolean
  error: string | null
  onRetry: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm text-center">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 text-sm text-stone-600">
            <Loader2 size={16} className="animate-spin" />
            正在登记项目 {workspacePath} ...
          </div>
        ) : error ? (
          <>
            <div className="text-sm text-red-700">登记项目失败：{error}</div>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-500"
            >
              <RefreshCcw size={12} />
              重试
            </button>
          </>
        ) : (
          <div className="text-sm text-stone-500">准备中...</div>
        )}
      </div>
    </div>
  )
}

export function SceneAttachPlaceholder({
  sceneId,
  isAttaching,
  error,
  onRetry,
}: {
  sceneId: string
  isAttaching: boolean
  error: string | null
  onRetry: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm text-center">
        {isAttaching ? (
          <div className="flex items-center justify-center gap-2 text-sm text-stone-600">
            <Loader2 size={16} className="animate-spin" />
            正在连接场景 {sceneId} ...
          </div>
        ) : error ? (
          <>
            <div className="text-sm text-red-700">连接场景失败：{error}</div>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-500"
            >
              <RefreshCcw size={12} />
              重试
            </button>
          </>
        ) : (
          <div className="text-sm text-stone-500">等待连接 {sceneId} ...</div>
        )}
      </div>
    </div>
  )
}
