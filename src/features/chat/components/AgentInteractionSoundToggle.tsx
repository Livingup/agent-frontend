import { Volume2, VolumeX } from "lucide-react"

import { useAgentInteractionSoundPreference } from "@/features/chat/runtime/agentInteractionSound"

export function AgentInteractionSoundToggle({
  agentInstanceId,
}: {
  agentInstanceId: string | null | undefined
}) {
  const [enabled, setEnabled] = useAgentInteractionSoundPreference(agentInstanceId)
  if (!agentInstanceId) return null

  const Icon = enabled ? Volume2 : VolumeX
  const title = enabled ? "当前 Agent 提示音已开启，点击关闭" : "当前 Agent 提示音已关闭，点击开启"

  return (
    <button
      type="button"
      className={`pointer-events-auto absolute left-3 top-[4.25rem] z-10 inline-flex items-center justify-center rounded-full p-1 transition-colors hover:bg-app-surface/80 hover:shadow-sm hover:backdrop-blur-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-app-accent-muted/20 ${
        enabled ? "bg-app-surface/80 text-app-accent-hover shadow-sm backdrop-blur-sm" : "text-app-subtle"
      }`}
      title={title}
      aria-label={title}
      aria-pressed={enabled}
      onClick={() => setEnabled(!enabled)}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  )
}
