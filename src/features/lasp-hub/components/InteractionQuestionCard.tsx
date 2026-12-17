import { AlertCircle, AlertTriangle, Box, Check, CheckCircle2, Clock } from "lucide-react"
import { useEffect, useMemo, useState, type MouseEvent } from "react"

import { createMarkdownRenderCacheKey } from "@/shared/components/markdownRenderCache"
import { RichMessageContent, type LocalFileLinkClickHandler } from "@/shared/components/RichMessageContent"
import { cn, themeClassNames } from "@/shared/theme/classes"
import { HubLocalPathConfirmDialog, type PendingLocalFileLink } from "./HubLocalPathConfirmDialog"
import {
  applyOptionSelectionChange,
  applyWriteInTextChange,
  buildInitialInteractionDraft,
  buildInteractionKey,
  computeInteractionDeadlineMs,
  describeInteractionResolution,
  effectiveQuestionAllowSkip,
  evaluateInteractionSubmissionReadiness,
  formatCountdownDuration,
  isInteractionTimedOut,
  normalizeHubTextFormat,
  resolveInteractionQuestions,
  shouldShowSettledInteractionSummary,
  toggleQuestionSkip,
} from "../model/laspHubRules"
import type {
  HubGroupMessage,
  HubInteractionAnswerPayload,
  HubTextFormat,
  InteractionSubmissionState,
  ManagedLaspInstance,
  RegisteredLaspClient,
} from "../model/laspHubTypes"

type InteractionQuestionCardProps = {
  message: HubGroupMessage
  instance: ManagedLaspInstance | null
  client: RegisteredLaspClient | null
  clientProduct: string
  shortDir: string
  sessionTitle: string
  timestamp: string
  submissionState?: InteractionSubmissionState
  onOpenContextMenu: (event: MouseEvent, message: HubGroupMessage) => void
  onUpdateDraftAnswers: (key: string, answers: HubInteractionAnswerPayload[]) => void
  onRespondInteraction: (payload: {
    instanceId: string
    epoch: number
    interactionId: string
    action: "submit" | "skip"
    answers: HubInteractionAnswerPayload[]
    reuseRequestId?: string | null
  }) => void
}

function QuestionMarkdownPrompt({
  text,
  format,
  slotKey,
  ownerId,
  onLocalFileLinkClick,
}: {
  text: string
  format: HubTextFormat
  slotKey: string
  ownerId: string
  onLocalFileLinkClick: LocalFileLinkClickHandler
}) {
  const markdownCacheKey = useMemo(
    () =>
      format === "markdown" && text
        ? createMarkdownRenderCacheKey({
            ownerId: ownerId || "lasp-hub",
            slot: slotKey,
            text,
            inverted: false,
          })
        : null,
    [format, ownerId, slotKey, text],
  )
  if (!text) return null
  return (
    <RichMessageContent
      text={text}
      format={format}
      plainTextVariant="inline"
      markdownCacheKey={markdownCacheKey}
      markdownCacheScopeId="lasp-hub"
      onLocalFileLinkClick={onLocalFileLinkClick}
    />
  )
}

export function InteractionQuestionCard({
  message,
  instance,
  client,
  clientProduct,
  shortDir,
  sessionTitle,
  timestamp,
  submissionState,
  onOpenContextMenu,
  onUpdateDraftAnswers,
  onRespondInteraction,
}: InteractionQuestionCardProps) {
  const [pendingLocalFile, setPendingLocalFile] = useState<PendingLocalFileLink | null>(null)
  const handleLocalFileLinkClick: LocalFileLinkClickHandler = (filePath, rawHref) => {
    setPendingLocalFile({ filePath, rawHref })
  }
  const effectiveInstanceId = message.instance_id ?? instance?.instance_id ?? null
  const effectiveEpoch = message.epoch ?? instance?.active_epoch ?? 1
  const interactionId = (message.interaction_id ?? "").trim()
  const key = effectiveInstanceId && interactionId
    ? buildInteractionKey(effectiveInstanceId, effectiveEpoch, interactionId)
    : ""

  const questions = useMemo(() => resolveInteractionQuestions(message), [message])
  const draftAnswers = useMemo(
    () =>
      submissionState?.draftAnswers && submissionState.draftAnswers.length > 0
        ? submissionState.draftAnswers
        : buildInitialInteractionDraft(questions),
    [questions, submissionState?.draftAnswers],
  )
  const answerMap = useMemo(
    () => new Map(draftAnswers.map((d) => [d.question_id, d])),
    [draftAnswers],
  )

  const phase = submissionState?.phase ?? "idle"
  const readiness = useMemo(
    () => evaluateInteractionSubmissionReadiness(questions, message.interaction_allow_skip, draftAnswers),
    [draftAnswers, message.interaction_allow_skip, questions],
  )

  const deadlineMs = useMemo(() => computeInteractionDeadlineMs(message), [message])
  const [nowMs, setNowMs] = useState<number>(() => Date.now())

  useEffect(() => {
    if (message.interaction_resolved || deadlineMs === null) return
    const current = Date.now()
    setNowMs(current)
    if (current >= deadlineMs) return
    const timer = window.setInterval(() => {
      const tickNow = Date.now()
      setNowMs(tickNow)
      if (tickNow >= deadlineMs) {
        window.clearInterval(timer)
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [deadlineMs, message.interaction_resolved])

  const timedOut = isInteractionTimedOut(message, nowMs)
  const isSettled = Boolean(message.interaction_resolved || timedOut)
  const remainingMs = !isSettled && deadlineMs !== null ? Math.max(0, deadlineMs - nowMs) : null
  const effResolution = message.interaction_resolved
    ? (message.interaction_resolution ?? "submitted")
    : timedOut
      ? "expired"
      : null

  const clientCanRespond = client?.capabilities?.can_respond_interaction === true
  const interactiveUnsupported = !clientCanRespond
  const controlsLocked =
    isSettled || phase === "submitting" || phase === "unknown" || interactiveUnsupported

  const settledMeta = useMemo(
    () =>
      describeInteractionResolution(
        effResolution,
        message.interaction_resolved_summary,
        timedOut,
      ),
    [effResolution, message.interaction_resolved_summary, timedOut],
  )
  const settledAnswerMap = useMemo(
    () => new Map((message.interaction_answers ?? []).map((a) => [a.question_id, a])),
    [message.interaction_answers],
  )
  const showSettledSummary = useMemo(
    () =>
      shouldShowSettledInteractionSummary(
        effResolution,
        questions,
        message.interaction_answers,
        message.interaction_resolved_summary,
        timedOut,
      ),
    [effResolution, message.interaction_answers, message.interaction_resolved_summary, questions, timedOut],
  )

  function handleOptionClick(questionId: string, optionId: string) {
    if (!key || controlsLocked) return
    onUpdateDraftAnswers(
      key,
      applyOptionSelectionChange(questions, draftAnswers, questionId, optionId),
    )
  }

  function handleWriteInChange(questionId: string, nextText: string) {
    if (!key || controlsLocked) return
    onUpdateDraftAnswers(
      key,
      applyWriteInTextChange(questions, draftAnswers, questionId, nextText),
    )
  }

  function handleToggleSkipQuestion(questionId: string) {
    if (!key || controlsLocked) return
    onUpdateDraftAnswers(
      key,
      toggleQuestionSkip(questions, draftAnswers, questionId, message.interaction_allow_skip),
    )
  }

  function handleSubmit(action: "submit" | "skip", reuseRequestId?: string | null) {
    if (!effectiveInstanceId || !interactionId || isSettled) return
    onRespondInteraction({
      instanceId: effectiveInstanceId,
      epoch: effectiveEpoch,
      interactionId,
      action,
      answers: action === "submit" ? readiness.cleanAnswers : [],
      reuseRequestId,
    })
  }

  return (
    <div
      className="flex w-full items-start gap-3"
      onContextMenu={(e) => {
        if (!effectiveInstanceId) return
        e.preventDefault()
        onOpenContextMenu(e, message)
      }}
    >
      <div className="mt-0.5 flex size-[30px] shrink-0 items-center justify-center rounded-[9px] border border-app-border bg-app-surface text-app-secondary shadow-sm">
        <Box size={15} />
      </div>

      <div className="min-w-0 max-w-[78%] flex-1 rounded-2xl border border-app-border/80 bg-app-surface px-4 py-3.5 text-sm text-app-primary shadow-card-soft">
        {/* 顶部归属与状态栏：静态纯文本 + 语义文字标识，零胶囊标签 */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-app-muted">
          <div className="flex flex-wrap items-center gap-1.5">
            {effectiveInstanceId && (
              <>
                <span title={(message.client_id ?? instance?.client_id) || undefined}>
                  {clientProduct}
                </span>
                {shortDir && (
                  <>
                    <span>·</span>
                    <span>{shortDir}</span>
                  </>
                )}
                <span>·</span>
                <span className="font-medium text-app-accent">{sessionTitle}</span>
              </>
            )}
            {timestamp && (
              <>
                {effectiveInstanceId && <span>·</span>}
                <span className="tabular-nums text-app-subtle">{timestamp}</span>
              </>
            )}
          </div>

          {isSettled ? (
            <div
              className={cn(
                "inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0",
                settledMeta.statusTone === "success" ? "text-app-success" : "text-app-muted",
              )}
            >
              {settledMeta.statusTone === "success" && <CheckCircle2 size={13} />}
              {effResolution === "expired" && <Clock size={12.5} />}
              <span>{settledMeta.statusLabel}</span>
            </div>
          ) : (
            <div
              className={cn(
                "inline-flex items-center gap-1.5 font-medium tabular-nums whitespace-nowrap shrink-0",
                phase === "error"
                  ? "text-app-danger"
                  : phase === "submitting"
                    ? "text-app-muted"
                    : "text-app-warning",
              )}
            >
              {remainingMs !== null && (
                <>
                  <Clock size={12} />
                  <span>剩余 {formatCountdownDuration(remainingMs)}</span>
                  <span className="text-app-subtle">·</span>
                </>
              )}
              <span>
                {phase === "unknown"
                  ? "回执待确认"
                  : phase === "error"
                    ? "提交失败"
                    : phase === "submitting"
                      ? "提交中…"
                      : questions.length > 1
                        ? `共 ${questions.length} 题 · 待作答`
                        : "需要确认"}
              </span>
            </div>
          )}
        </div>

        {/* 终态只读卡片：方式 A 原位高亮呈现问题、已选项/自定义输入与作废说明，不生成重复用户气泡 */}
        {isSettled ? (
          <div>
            {questions.length > 1 || questions.some((q) => q.options.length > 0) || settledAnswerMap.size > 0 ? (
              <div
                className={cn(
                  "space-y-3",
                  questions.length > 3 && "max-h-[460px] overflow-y-auto pr-1",
                )}
              >
                {questions.map((q, qIdx) => {
                  const ans = settledAnswerMap.get(q.question_id)
                  const selectedIds = ans?.selected_option_ids ?? []
                  const qFormat = normalizeHubTextFormat(
                    q.text_format ?? message.text_format,
                    "interaction",
                  )
                  return (
                    <div
                      key={q.question_id}
                      className={cn(qIdx > 0 && "border-t border-app-border/70 pt-3")}
                    >
                      {questions.length > 1 && (
                        <div className="mb-1 text-[11px] font-medium text-app-muted tabular-nums">
                          {qIdx + 1} / {questions.length}
                        </div>
                      )}
                      <div className="text-[13.5px] font-medium leading-relaxed text-app-secondary">
                        <QuestionMarkdownPrompt
                          text={q.prompt}
                          format={qFormat}
                          slotKey={`${message.entry_id}:settled:${q.question_id}`}
                          ownerId={effectiveInstanceId || "lasp-hub"}
                          onLocalFileLinkClick={handleLocalFileLinkClick}
                        />
                      </div>

                      {ans?.skipped ? (
                        <div className="mt-1.5 rounded-lg bg-app-surface-muted px-2.5 py-1.5 text-xs text-app-muted">
                          已跳过此题
                        </div>
                      ) : (
                        <>
                          {q.options.length > 0 && (
                            <div className="mt-1.5 space-y-1">
                              {q.options.map((opt) => {
                                const isChosen = selectedIds.includes(opt.option_id)
                                return (
                                  <div
                                    key={opt.option_id}
                                    className={cn(
                                      "flex items-start gap-2 rounded-lg px-3 py-1.5 text-xs",
                                      isChosen
                                        ? "bg-app-success-surface/75 text-app-primary"
                                        : "text-app-muted opacity-65",
                                    )}
                                  >
                                    {isChosen ? (
                                      <CheckCircle2
                                        size={13.5}
                                        className="mt-0.5 shrink-0 text-app-success"
                                      />
                                    ) : q.is_multi_select ? (
                                      <span
                                        aria-hidden="true"
                                        className="mt-0.5 size-3.5 shrink-0 rounded-[4px] border border-app-border-strong/70 bg-app-surface"
                                      />
                                    ) : (
                                      <span
                                        aria-hidden="true"
                                        className="mt-0.5 size-3.5 shrink-0 rounded-full border border-app-border-strong/70 bg-app-surface"
                                      />
                                    )}
                                    <span className="min-w-0 flex-1">
                                      <span className={cn("block leading-snug", isChosen && "font-medium")}>
                                        {opt.label}
                                      </span>
                                      {opt.description && (
                                        <span className="mt-0.5 block text-[11px] text-app-muted">
                                          {opt.description}
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                )
                              })}
                            </div>
                          )}

                          {ans?.write_in_text && (
                            <div className="mt-1.5 rounded-lg bg-app-success-surface/65 px-3 py-1.5 text-xs text-app-primary">
                              <span className="font-medium text-app-success">补充回答：</span>
                              <span>{ans.write_in_text}</span>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="text-[13.5px] text-app-secondary">
                <QuestionMarkdownPrompt
                  text={message.content || questions[0]?.prompt || ""}
                  format={normalizeHubTextFormat(message.text_format, "interaction")}
                  slotKey={`${message.entry_id}:resolved`}
                  ownerId={effectiveInstanceId || "lasp-hub"}
                  onLocalFileLinkClick={handleLocalFileLinkClick}
                />
              </div>
            )}
            {showSettledSummary && (
              <div className="mt-2.5 rounded-lg bg-app-surface-muted px-3 py-2 text-xs leading-relaxed text-app-secondary">
                {settledMeta.summaryText}
              </div>
            )}
          </div>
        ) : (
          <div>
            <div
              className={cn(
                "space-y-3.5",
                questions.length > 3 && "max-h-[460px] overflow-y-auto pr-1",
              )}
            >
              {questions.map((q, qIdx) => {
                const draft = answerMap.get(q.question_id) ?? {
                  question_id: q.question_id,
                  selected_option_ids: [],
                  write_in_text: null,
                  skipped: false,
                }
                const allowQuestionSkip = effectiveQuestionAllowSkip(q, message.interaction_allow_skip)
                const isQuestionSkipped = Boolean(draft.skipped) && allowQuestionSkip
                const qFormat = normalizeHubTextFormat(q.text_format ?? message.text_format, "interaction")
                const modeLabel = q.is_multi_select
                  ? (q.allow_write_in ? "多选（可同时补充说明）" : "多选")
                  : (q.allow_write_in ? "单选" : "单选确认")

                return (
                  <div
                    key={q.question_id}
                    className={cn(qIdx > 0 && "border-t border-app-border/70 pt-3.5")}
                  >
                    {(questions.length > 1 || allowQuestionSkip) && (
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                        {questions.length > 1 ? (
                          <span className="text-app-muted tabular-nums">
                            {qIdx + 1} / {questions.length} · {modeLabel}
                          </span>
                        ) : (
                          <span />
                        )}
                        {allowQuestionSkip && !interactiveUnsupported && (
                          <button
                            type="button"
                            disabled={controlsLocked}
                            onClick={() => handleToggleSkipQuestion(q.question_id)}
                            className="whitespace-nowrap shrink-0 text-xs text-app-muted transition hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isQuestionSkipped ? "已跳过此题 · 撤销" : "跳过本题"}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="text-[14px] font-medium leading-relaxed text-app-primary">
                      <QuestionMarkdownPrompt
                        text={q.prompt}
                        format={qFormat}
                        slotKey={`${message.entry_id}:${q.question_id}`}
                        ownerId={effectiveInstanceId || "lasp-hub"}
                        onLocalFileLinkClick={handleLocalFileLinkClick}
                      />
                    </div>

                    {isQuestionSkipped ? (
                      <div className="mt-2 rounded-lg bg-app-surface-muted px-3 py-2 text-xs text-app-muted">
                        已标记跳过此题，确认提交后将按跳过继续。
                      </div>
                    ) : (
                      <>
                        {q.options.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {q.options.map((opt) => {
                              const isSelected = draft.selected_option_ids.includes(opt.option_id)
                              return (
                                <button
                                  key={opt.option_id}
                                  type="button"
                                  disabled={controlsLocked}
                                  onClick={() => handleOptionClick(q.question_id, opt.option_id)}
                                  className={cn(
                                    "flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left transition",
                                    isSelected
                                      ? "bg-app-selected text-app-primary"
                                      : "text-app-primary hover:bg-app-surface-hover",
                                    "disabled:cursor-not-allowed disabled:opacity-55",
                                  )}
                                >
                                  {q.is_multi_select ? (
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition",
                                        isSelected
                                          ? "border-app-accent bg-app-accent text-white"
                                          : "border-app-border-strong bg-app-surface",
                                      )}
                                    >
                                      {isSelected && <Check size={11} strokeWidth={2.5} />}
                                    </span>
                                  ) : (
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition",
                                        isSelected
                                          ? "border-app-accent bg-app-surface"
                                          : "border-app-border-strong bg-app-surface",
                                      )}
                                    >
                                      {isSelected && (
                                        <span className="size-2 rounded-full bg-app-accent" />
                                      )}
                                    </span>
                                  )}

                                  <span className="min-w-0 flex-1">
                                    <span className="block text-[13px] font-medium leading-snug text-app-primary">
                                      {opt.label}
                                    </span>
                                    {opt.description && (
                                      <span className="mt-0.5 block text-xs leading-relaxed text-app-muted">
                                        {opt.description}
                                      </span>
                                    )}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        )}

                        {q.allow_write_in && (
                          <div
                            className={cn(
                              "mt-2.5",
                              q.options.length > 0 && "border-t border-app-border/50 pt-2.5",
                            )}
                          >
                            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                              <label
                                htmlFor={`write-in-${message.entry_id}-${q.question_id}`}
                                className="font-medium text-app-secondary"
                              >
                                {q.is_multi_select ? "其他（补充说明）" : "其他（自定义输入）"}
                              </label>
                              {!q.is_multi_select && q.options.length > 0 && (
                                <span className="text-[11px] text-app-muted">
                                  单选模式下填写自定义内容将自动取消上方选项
                                </span>
                              )}
                            </div>
                            <input
                              id={`write-in-${message.entry_id}-${q.question_id}`}
                              type="text"
                              disabled={controlsLocked}
                              value={draft.write_in_text ?? ""}
                              onChange={(e) => handleWriteInChange(q.question_id, e.target.value)}
                              placeholder={
                                q.write_in_placeholder || "输入预设之外的答复内容…"
                              }
                              className={cn(themeClassNames.form.input, "h-9 w-full px-3 text-[13px]")}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )
              })}
            </div>

            {phase === "unknown" && (
              <div
                className={cn(
                  themeClassNames.state.warningAlert,
                  "mt-3 flex items-start gap-2 rounded-lg text-xs",
                )}
              >
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>
                  等待客户端回执超时，原端可能已处理，已暂锁控件以防重复提交。
                </span>
              </div>
            )}

            {phase === "error" && (
              <div
                className={cn(
                  themeClassNames.state.dangerAlert,
                  "mt-3 flex items-start gap-2 rounded-lg text-xs",
                )}
              >
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span>
                  提交失败{submissionState?.errorCode ? `（${submissionState.errorCode}）` : ""}：
                  {submissionState?.errorMessage || "请检查客户端连接后重试。"}
                </span>
              </div>
            )}

            {interactiveUnsupported && (
              <div className={cn(themeClassNames.surface.subtle, "mt-3 px-3 py-2 text-xs text-app-muted")}>
                当前客户端未开启结构化作答能力，请在原端窗口直接处理此询问。
              </div>
            )}

            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
              {questions.length > 1 ? (
                <span className="text-xs text-app-muted tabular-nums">
                  已完成 {readiness.completedCount} / {readiness.totalCount} 题
                </span>
              ) : (
                <span />
              )}

              {!interactiveUnsupported && (
                <div className="flex items-center gap-2">
                  {message.interaction_allow_skip === true && (
                    <button
                      type="button"
                      disabled={phase === "submitting" || phase === "unknown"}
                      onClick={() => handleSubmit("skip")}
                      className={cn(
                        themeClassNames.button.secondary,
                        "h-8 px-3.5 text-xs whitespace-nowrap shrink-0",
                      )}
                    >
                      跳过
                    </button>
                  )}

                  {phase === "unknown" && submissionState ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleSubmit(submissionState.lastAction, submissionState.requestId)
                      }
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-app-warning-border bg-app-warning-surface px-3.5 text-xs font-medium text-app-warning transition hover:bg-app-warning-surface/80 whitespace-nowrap shrink-0"
                    >
                      重新确认提交
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={phase === "submitting" || !readiness.ready}
                      onClick={() => handleSubmit("submit", submissionState?.requestId)}
                      className={cn(
                        themeClassNames.button.primary,
                        "h-8 px-4 text-xs whitespace-nowrap shrink-0",
                      )}
                    >
                      {phase === "submitting"
                        ? "提交中…"
                        : phase === "error"
                          ? "重新提交"
                          : "确认提交"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      {pendingLocalFile && (
        <HubLocalPathConfirmDialog target={pendingLocalFile} onClose={() => setPendingLocalFile(null)} />
      )}
    </div>
  )
}
