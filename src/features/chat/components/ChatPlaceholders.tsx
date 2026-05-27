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
      <div className="w-full max-w-xl rounded-2xl border border-slate-200/80 bg-white/[0.88] p-6 shadow-[0_18px_46px_rgba(15,23,42,0.07)]">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-[#263a63] text-white shadow-[0_10px_24px_rgba(38,58,99,0.20)]">
            <FolderOpen size={20} />
          </div>
          <div>
            <div className="text-base font-semibold text-slate-950">Open workspace</div>
            <div className="mt-1 text-sm text-slate-500">Enter a project path accessible by the backend service.</div>
          </div>
        </div>
        <div className="mt-5 flex gap-2">
          <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onOpen()
            }}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[#4f6f96]/55 focus:ring-2 focus:ring-[#4f6f96]/10"
            placeholder="Example: G:\\project\\AgentRuntime"
          />
          <button
            onClick={onOpen}
            disabled={isLoading || !value.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#263a63] px-4 py-2 text-sm font-medium text-white shadow-[0_10px_22px_rgba(38,58,99,0.18)] transition hover:bg-[#304875] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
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
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white/[0.88] p-6 text-center shadow-[0_18px_46px_rgba(15,23,42,0.07)]">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 text-sm text-slate-600">
            <Loader2 size={16} className="animate-spin" />
            正在登记项目 {workspacePath} ...
          </div>
        ) : error ? (
          <>
            <div className="text-sm text-red-700">登记项目失败：{error}</div>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-slate-300 hover:text-slate-950"
            >
              <RefreshCcw size={12} />
              重试
            </button>
          </>
        ) : (
          <div className="text-sm text-slate-500">准备中...</div>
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
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white/[0.88] p-6 text-center shadow-[0_18px_46px_rgba(15,23,42,0.07)]">
        {isAttaching ? (
          <div className="flex items-center justify-center gap-2 text-sm text-slate-600">
            <Loader2 size={16} className="animate-spin" />
            正在连接场景 {sceneId} ...
          </div>
        ) : error ? (
          <>
            <div className="text-sm text-red-700">连接场景失败：{error}</div>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-slate-300 hover:text-slate-950"
            >
              <RefreshCcw size={12} />
              重试
            </button>
          </>
        ) : (
          <div className="text-sm text-slate-500">等待连接 {sceneId} ...</div>
        )}
      </div>
    </div>
  )
}
