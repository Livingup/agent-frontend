import { useEffect, useRef, useState } from "react"

import { useChatStore } from "@/features/chat/model/chatStore"

const COMPOSER_STORE_SYNC_DELAY_MS = 250

type ComposerDraftOwner = {
  sceneId: string
  agentInstanceId: string | null | undefined
}

function readStoreDraft(sceneId: string, agentInstanceId: string | null | undefined): string {
  const slice = useChatStore.getState().scenes[sceneId]
  if (!slice) return ""
  if (!agentInstanceId) return slice.composerDraft
  return slice.composerDraftsByAgentInstanceId?.[agentInstanceId] ?? ""
}

/**
 * Keeps keystroke rendering local to Composer while preserving chatStore as the durable
 * draft authority. Typing is written through after a short idle window; submit, blur,
 * drop insertion and unmount flush immediately so external actions never lose text.
 */
export function useComposerDraft(sceneId: string, agentInstanceId: string | null | undefined) {
  const composerScopeId = agentInstanceId ?? sceneId
  const storeDraft = useChatStore((state) => {
    const slice = state.scenes[sceneId]
    if (!slice) return ""
    if (!agentInstanceId) return slice.composerDraft
    return slice.composerDraftsByAgentInstanceId?.[agentInstanceId] ?? ""
  })
  const [localDraftsByScopeId, setLocalDraftsByScopeId] = useState<Record<string, string>>({})
  const localDraftsRef = useRef<Record<string, string>>({})
  const ownersByScopeIdRef = useRef<Record<string, ComposerDraftOwner>>({})
  const lastWrittenByScopeIdRef = useRef<Record<string, string>>({})
  const flushTimersByScopeIdRef = useRef<Map<string, number>>(new Map())
  const previousScopeIdRef = useRef(composerScopeId)
  const isComposingRef = useRef(false)
  ownersByScopeIdRef.current[composerScopeId] = { sceneId, agentInstanceId }

  const writeLocalDraft = (scopeId: string, nextValue: string) => {
    localDraftsRef.current = { ...localDraftsRef.current, [scopeId]: nextValue }
    setLocalDraftsByScopeId((current) => (current[scopeId] === nextValue ? current : { ...current, [scopeId]: nextValue }))
  }

  const flushDraftScope = (scopeId: string) => {
    const timerId = flushTimersByScopeIdRef.current.get(scopeId)
    if (timerId !== undefined) window.clearTimeout(timerId)
    flushTimersByScopeIdRef.current.delete(scopeId)
    const owner = ownersByScopeIdRef.current[scopeId]
    const nextValue = localDraftsRef.current[scopeId]
    if (!owner || nextValue === undefined) return
    if (readStoreDraft(owner.sceneId, owner.agentInstanceId) === nextValue) return
    lastWrittenByScopeIdRef.current[scopeId] = nextValue
    useChatStore.getState().setComposerDraft(owner.sceneId, nextValue, owner.agentInstanceId)
  }

  const scheduleFlushScope = (scopeId: string) => {
    const existingTimerId = flushTimersByScopeIdRef.current.get(scopeId)
    if (existingTimerId !== undefined) window.clearTimeout(existingTimerId)
    const timerId = window.setTimeout(() => flushDraftScope(scopeId), COMPOSER_STORE_SYNC_DELAY_MS)
    flushTimersByScopeIdRef.current.set(scopeId, timerId)
  }

  useEffect(() => {
    const scopeChanged = previousScopeIdRef.current !== composerScopeId
    previousScopeIdRef.current = composerScopeId
    if (scopeChanged) isComposingRef.current = false
    if (!scopeChanged && isComposingRef.current) return
    if (!scopeChanged && lastWrittenByScopeIdRef.current[composerScopeId] === storeDraft) return
    const hasPendingLocalWrite = flushTimersByScopeIdRef.current.has(composerScopeId)
    if (scopeChanged && hasPendingLocalWrite) return
    const timerId = flushTimersByScopeIdRef.current.get(composerScopeId)
    if (timerId !== undefined) window.clearTimeout(timerId)
    flushTimersByScopeIdRef.current.delete(composerScopeId)
    if (localDraftsRef.current[composerScopeId] === storeDraft) return
    writeLocalDraft(composerScopeId, storeDraft)
  }, [composerScopeId, storeDraft])

  useEffect(() => () => {
    for (const timerId of flushTimersByScopeIdRef.current.values()) window.clearTimeout(timerId)
    flushTimersByScopeIdRef.current.clear()
    for (const [scopeId, owner] of Object.entries(ownersByScopeIdRef.current)) {
      const nextValue = localDraftsRef.current[scopeId]
      if (nextValue === undefined) continue
      if (readStoreDraft(owner.sceneId, owner.agentInstanceId) === nextValue) continue
      useChatStore.getState().setComposerDraft(owner.sceneId, nextValue, owner.agentInstanceId)
    }
  }, [])

  const beginComposition = () => {
    isComposingRef.current = true
    const existingTimerId = flushTimersByScopeIdRef.current.get(composerScopeId)
    if (existingTimerId !== undefined) window.clearTimeout(existingTimerId)
    flushTimersByScopeIdRef.current.delete(composerScopeId)
  }

  const updateDraft = (nextValue: string) => {
    const currentValue = localDraftsRef.current[composerScopeId] ?? storeDraft
    if (currentValue === nextValue) return
    writeLocalDraft(composerScopeId, nextValue)
    if (isComposingRef.current) return
    scheduleFlushScope(composerScopeId)
  }

  const endComposition = (nextValue: string) => {
    isComposingRef.current = false
    writeLocalDraft(composerScopeId, nextValue)
    scheduleFlushScope(composerScopeId)
  }

  const replaceDraft = (nextValue: string) => {
    isComposingRef.current = false
    writeLocalDraft(composerScopeId, nextValue)
    flushDraftScope(composerScopeId)
  }

  return {
    value: localDraftsByScopeId[composerScopeId] ?? storeDraft,
    updateDraft,
    replaceDraft,
    readDraft: () => localDraftsRef.current[composerScopeId] ?? storeDraft,
    flushDraft: () => {
      isComposingRef.current = false
      flushDraftScope(composerScopeId)
    },
    beginComposition,
    endComposition,
  }
}
