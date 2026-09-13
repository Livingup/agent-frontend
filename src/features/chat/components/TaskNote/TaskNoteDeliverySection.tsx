import { CheckCircle2, Database, FileCheck, Package, RotateCcw, XCircle } from "lucide-react"
import { memo } from "react"

import type { ArtifactItem, ExternalStateItem, ValidationItem } from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNoteDeliverySectionProps = {
  artifacts: ArtifactItem[]
  validations: ValidationItem[]
  externalStates: ExternalStateItem[]
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNoteDeliverySection = memo(function TaskNoteDeliverySection({
  artifacts,
  validations,
  externalStates,
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNoteDeliverySectionProps) {
  const totalCount = artifacts.length + validations.length + externalStates.length

  return (
    <TaskNoteSectionCard
      title="交付产物与验证结论 (Delivery & Validation)"
      icon={<Package size={14} className="text-emerald-500" />}
      count={totalCount}
      origin="mixed"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={totalCount === 0}
      emptyText="暂无交付产物、验证结论与外部环境变更（按需发生）"
    >
      <div className="flex flex-col gap-3 text-xs text-slate-700 dark:text-slate-300">
        {/* 1. 验证检查结论 (Validations) */}
        {validations.length > 0 ? (
          <div>
            <div className="flex items-center gap-1.5 mb-1.5 font-medium text-slate-600 dark:text-slate-400">
              <FileCheck size={13} className="text-emerald-500" />
              <span>验证与检查结论 (Validations)</span>
            </div>

            <div className="flex flex-col gap-1.5">
              {validations.map((val) => {
                const isPassed = val.conclusion === "passed"
                const isFailed = val.conclusion === "failed"
                return (
                  <div
                    key={val.validation_id}
                    className={[
                      "rounded-lg border p-2",
                      isPassed
                        ? "border-emerald-200/80 bg-emerald-50/50 text-emerald-950 dark:border-emerald-950/80 dark:bg-emerald-950/20 dark:text-emerald-200"
                        : isFailed
                        ? "border-rose-200/80 bg-rose-50/60 text-rose-950 dark:border-rose-950/80 dark:bg-rose-950/20 dark:text-rose-200"
                        : "border-slate-200/80 bg-slate-50/50 text-slate-800 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-200",
                    ].join(" ")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold">
                        {isPassed ? (
                          <CheckCircle2 size={13} className="text-emerald-600" />
                        ) : isFailed ? (
                          <XCircle size={13} className="text-rose-600" />
                        ) : null}
                        <span>{val.validation_scope}</span>
                      </div>
                      <span
                        className={[
                          "rounded px-1.5 py-0.2 text-[9px] font-semibold uppercase",
                          isPassed
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300"
                            : isFailed
                            ? "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-300"
                            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
                        ].join(" ")}
                      >
                        {val.conclusion}
                      </span>
                    </div>

                    <div className="mt-1 text-[11px] leading-relaxed opacity-90">
                      {val.validation_content}
                    </div>

                    {val.uncovered_scope ? (
                      <div className="mt-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                        未覆盖范围：{val.uncovered_scope}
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
          <div>
            <div className="flex items-center gap-1.5 mb-1.5 font-medium text-slate-600 dark:text-slate-400">
              <Package size={13} className="text-blue-500" />
              <span>物理产物与变更账本 (Artifacts)</span>
            </div>

            <div className="flex flex-col gap-1">
              {artifacts.map((art) => (
                <div
                  key={art.artifact_id}
                  className="flex items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50/50 px-2 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-800/30"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={[
                        "rounded px-1 py-0.2 text-[9px] font-mono",
                        art.type === "file_create"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : art.type === "file_modify"
                          ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                          : art.type === "file_delete"
                          ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
                      ].join(" ")}
                    >
                      {art.type}
                    </span>
                    <span className="truncate font-mono text-slate-800 dark:text-slate-200">
                      {art.file_path || art.content || "(无文件路径)"}
                    </span>
                  </div>

                  <span className="shrink-0 text-[10px] text-slate-400">
                    {art.type === "other" ? "Agent" : "Runtime"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* 3. 外部持久状态变更 (External States) */}
        {externalStates.length > 0 ? (
          <div>
            <div className="flex items-center gap-1.5 mb-1.5 font-medium text-slate-600 dark:text-slate-400">
              <Database size={13} className="text-purple-500" />
              <span>外部持久化状态变更 (External States)</span>
            </div>

            <div className="flex flex-col gap-1.5">
              {externalStates.map((ext) => (
                <div
                  key={ext.external_state_id}
                  className="rounded-lg border border-slate-100 bg-slate-50/50 p-2 dark:border-slate-800 dark:bg-slate-800/30"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {ext.target_identifier} ({ext.target_type})
                    </span>
                    <span
                      className={[
                        "rounded px-1.5 py-0.2 text-[9px]",
                        ext.reversibility === "reversible"
                          ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
                      ].join(" ")}
                    >
                      {ext.reversibility}
                    </span>
                  </div>

                  <div className="mt-1 text-slate-600 dark:text-slate-400">
                    <span className="font-medium">变更内容：</span>
                    {ext.change_content}
                  </div>

                  <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                    <span className="font-medium">当前状态：</span>
                    {ext.current_state}
                  </div>

                  {ext.rollback_info ? (
                    <div className="mt-1 flex items-start gap-1 rounded bg-amber-50/60 p-1 text-[10px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                      <RotateCcw size={11} className="mt-0.5 shrink-0" />
                      <span>回滚指引：{ext.rollback_info}</span>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
