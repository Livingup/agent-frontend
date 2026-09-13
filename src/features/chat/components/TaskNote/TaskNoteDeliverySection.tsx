import { Database, FileCheck, Package } from "lucide-react"
import { memo, useMemo } from "react"

import type {
  ArtifactItem,
  CommandItem,
  ExternalStateItem,
  ValidationItem,
} from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNoteDeliverySectionProps = {
  artifacts: ArtifactItem[]
  validations: ValidationItem[]
  externalStates: ExternalStateItem[]
  commands?: CommandItem[]
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNoteDeliverySection = memo(function TaskNoteDeliverySection({
  artifacts,
  validations,
  externalStates,
  commands = [],
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNoteDeliverySectionProps) {
  const totalCount = artifacts.length + validations.length + externalStates.length

  const commandMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of commands) {
      map.set(c.command_id, c.command_line)
    }
    return map
  }, [commands])

  return (
    <TaskNoteSectionCard
      title="交付产物与验证保障 (Deliverables & Validation)"
      icon={<Package size={14} className="text-emerald-500" />}
      count={totalCount}
      origin="mixed"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={totalCount === 0}
      emptyText="暂无交付产物、验证结论与外部环境变更（按需发生）"
    >
      <div className="flex flex-col gap-3 text-xs text-app-secondary">
        {/* 1. 验证检查结论 (Validations) */}
        {validations.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-app-primary">
              <FileCheck size={13} className="text-emerald-500" />
              <span>质量验证结论 (Verification & Testing)</span>
            </div>

            <div className="flex flex-col gap-2 pl-1">
              {validations.map((val) => {
                const isPassed = val.conclusion === "passed"
                const isFailed = val.conclusion === "failed"
                const commandLine = val.command_id ? commandMap.get(val.command_id) : null

                return (
                  <div
                    key={val.validation_id}
                    className={[
                      "border-l-2 py-0.5 pl-2.5 leading-relaxed",
                      isPassed
                        ? "border-emerald-500/60 dark:border-emerald-600/60"
                        : isFailed
                        ? "border-rose-500 dark:border-rose-600"
                        : "border-app-border",
                    ].join(" ")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-app-primary">
                        {val.validation_scope}
                      </span>
                      <span
                        className={[
                          "font-mono text-[10px] font-semibold uppercase",
                          isPassed
                            ? "text-emerald-600 dark:text-emerald-400"
                            : isFailed
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-amber-600 dark:text-amber-400",
                        ].join(" ")}
                      >
                        {val.conclusion}
                      </span>
                    </div>

                    <div className="mt-0.5 text-xs text-app-secondary">
                      {val.validation_content}
                    </div>

                    {val.uncovered_scope ? (
                      <div className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                        未覆盖范围：{val.uncovered_scope}
                      </div>
                    ) : null}

                    {commandLine ? (
                      <div className="mt-1 flex items-baseline gap-1.5 font-mono text-[10px] text-app-muted">
                        <span className="shrink-0 font-semibold text-app-secondary">验证命令：</span>
                        <span className="select-none text-app-muted">$</span>
                        <code className="truncate rounded bg-app-shell/60 px-1 py-0.2 text-app-primary">
                          {commandLine}
                        </code>
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* 2. 交付产物账本 (Artifacts) */}
        {artifacts.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-app-primary">
              <Package size={13} className="text-blue-500" />
              <span>文件与代码产物账本 (Artifact Records)</span>
            </div>

            <div className="flex flex-col gap-1 pl-1">
              {artifacts.map((art) => (
                <div
                  key={art.artifact_id}
                  className="flex items-center justify-between gap-2 py-0.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={[
                        "font-mono text-[9px] font-semibold uppercase",
                        art.type === "file_create"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : art.type === "file_modify"
                          ? "text-blue-600 dark:text-blue-400"
                          : art.type === "file_delete"
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-app-muted",
                      ].join(" ")}
                    >
                      {art.type.replace("file_", "")}
                    </span>
                    <code className="truncate rounded bg-app-shell/60 px-1 py-0.2 font-mono text-[11px] text-app-primary">
                      {art.file_path || art.content || "(无文件路径)"}
                    </code>
                  </div>

                  <span className="shrink-0 font-mono text-[10px] text-app-muted">
                    {art.type === "other" ? "Agent" : "Runtime"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* 3. 外部持久状态变更 (External States) */}
        {externalStates.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-app-primary">
              <Database size={13} className="text-purple-500" />
              <span>外部基础设施与持久状态 (External States)</span>
            </div>

            <div className="flex flex-col gap-2 pl-1">
              {externalStates.map((ext) => {
                const commandLine = ext.command_id ? commandMap.get(ext.command_id) : null

                return (
                  <div
                    key={ext.external_state_id}
                    className="border-l-2 border-purple-400/50 py-0.5 pl-2.5 leading-relaxed dark:border-purple-600/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-app-primary">
                        {ext.target_identifier} ({ext.target_type})
                      </span>
                      <span className="font-mono text-[10px] text-app-muted">
                        {ext.reversibility}
                      </span>
                    </div>

                    <div className="mt-0.5 text-xs text-app-secondary">
                      <span className="font-medium text-app-primary">变更：</span>
                      <span>{ext.change_content}</span>
                    </div>

                    <div className="text-[11px] text-app-muted">
                      <span className="font-medium text-app-secondary">当前状态：</span>
                      <span>{ext.current_state}</span>
                    </div>

                    {ext.rollback_info ? (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300">
                        <span className="font-medium">回滚方案：</span>
                        <span>{ext.rollback_info}</span>
                      </div>
                    ) : null}

                    {commandLine ? (
                      <div className="mt-1 flex items-baseline gap-1.5 font-mono text-[10px] text-app-muted">
                        <span className="shrink-0 font-semibold text-app-secondary">关联命令：</span>
                        <span className="select-none text-app-muted">$</span>
                        <code className="truncate rounded bg-app-shell/60 px-1 py-0.2 text-app-primary">
                          {commandLine}
                        </code>
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
