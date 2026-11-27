import { X } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"

import { DarkSelect } from "@/shared/components/DarkSelect"
import { cn, themeClassNames } from "@/shared/theme/classes"
import type { RegisteredLaspClient } from "../model/laspHubTypes"

type CreateInstanceModalProps = {
  open: boolean
  clients: RegisteredLaspClient[]
  initialClientId?: string | null
  initialWorkspacePath?: string | null
  onClose: () => void
  onSubmit: (payload: {
    client_id: string
    agent_id: string
    workspace_path: string
    nickname?: string
  }) => Promise<void>
}

export function CreateInstanceModal({
  open,
  clients,
  initialClientId,
  initialWorkspacePath,
  onClose,
  onSubmit,
}: CreateInstanceModalProps) {
  const onlineCreatable = clients.filter(
    (c) => c.online && c.capabilities?.can_create && c.agents.length > 0,
  )
  const [clientId, setClientId] = useState("")
  const [agentId, setAgentId] = useState("")
  const [workspacePath, setWorkspacePath] = useState("")
  const [nickname, setNickname] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setErrorMsg(null)
    const preferred =
      onlineCreatable.find((c) => c.client_id === initialClientId) ?? onlineCreatable[0]
    const nextClientId = preferred?.client_id ?? ""
    setClientId(nextClientId)
    setAgentId(preferred?.agents[0]?.agent_id ?? "")
    setWorkspacePath(initialWorkspacePath ?? "")
    setNickname("")
  }, [open, initialClientId, initialWorkspacePath, clients])

  const selectedClient = onlineCreatable.find((c) => c.client_id === clientId) ?? null
  const agentOptions = (selectedClient?.agents ?? []).map((a) => ({
    value: a.agent_id,
    label: a.description ? `${a.name} — ${a.description}` : a.name,
  }))

  useEffect(() => {
    if (!selectedClient) {
      setAgentId("")
      return
    }
    if (!selectedClient.agents.some((a) => a.agent_id === agentId)) {
      setAgentId(selectedClient.agents[0]?.agent_id ?? "")
    }
  }, [selectedClient, agentId])

  if (!open) return null

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setErrorMsg(null)
    if (!clientId) {
      setErrorMsg("当前没有可用的在线可创建客户端。")
      return
    }
    if (!agentId) {
      setErrorMsg("请选择要绑定的公开 Agent 定义。")
      return
    }
    if (!workspacePath.trim()) {
      setErrorMsg("请填写目标工作区（workspace_path）绝对路径。")
      return
    }
    setSubmitting(true)
    try {
      await onSubmit({
        client_id: clientId,
        agent_id: agentId,
        workspace_path: workspacePath.trim(),
        nickname: nickname.trim() || undefined,
      })
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "创建受管实例失败")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center p-4",
        themeClassNames.layout.modalOverlay,
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={cn(themeClassNames.surface.panel, "w-full max-w-lg overflow-hidden")}
        role="dialog"
        aria-modal="true"
        aria-label="新建受管会话实例"
      >
        <div className="flex items-center justify-between border-b border-app-border/80 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-app-primary">新建受管会话实例</h2>
            <p className="mt-0.5 text-xs text-app-muted">
              选择在线客户端、已显式公开的 Agent 定义与本地项目目录。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className={cn(themeClassNames.button.icon, "h-7 w-7")}
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4 text-xs">
          {errorMsg && <div className={themeClassNames.state.dangerAlert}>{errorMsg}</div>}
          {onlineCreatable.length === 0 ? (
            <div className={themeClassNames.state.warningAlert}>
              暂无已连接且开放了可用 Agent 定义（需在「Agent 定义」页面开启「通过 LASP 对外公开」且配置默认策略组）的在线客户端。
            </div>
          ) : (
            <>
              <div>
                <label className="mb-1 block font-medium text-app-secondary">目标客户端</label>
                <DarkSelect
                  value={clientId}
                  onChange={setClientId}
                  options={onlineCreatable.map((c) => ({
                    value: c.client_id,
                    label: `${c.client_id} (${c.client_type})`,
                  }))}
                  mono
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-app-secondary">Agent 角色定义</label>
                <DarkSelect value={agentId} onChange={setAgentId} options={agentOptions} />
              </div>

              <div>
                <label className="mb-1 block font-medium text-app-secondary">
                  项目目录绝对路径（workspace_path）
                </label>
                <input
                  value={workspacePath}
                  onChange={(e) => setWorkspacePath(e.target.value)}
                  placeholder="G:\project\agent"
                  className={cn(themeClassNames.form.input, "w-full px-3 py-2 font-mono text-xs")}
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-app-secondary">会话别名（可选）</label>
                <input
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="例如：后端重构助手"
                  className={cn(themeClassNames.form.input, "w-full px-3 py-2 text-xs")}
                />
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-app-border/80 pt-3">
            <button type="button" onClick={onClose} className={themeClassNames.button.secondary}>
              取消
            </button>
            <button
              type="submit"
              disabled={submitting || onlineCreatable.length === 0}
              className={themeClassNames.button.primary}
            >
              {submitting ? "创建中..." : "立即创建"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
