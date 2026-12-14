import { useCallback, useLayoutEffect, useReducer, useRef, useState } from "react"

import { nextSheetPhase, projectKey } from "../model/laspHubPresentation"
import type { InstanceAction } from "../model/laspHubRules"
import { useLaspHubStore } from "../model/laspHubStore"
import type { useLaspHubController } from "./useLaspHubController"

function useCollapsedKeys() {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set())
  const change = useCallback((key: string, expand = false) => {
    setKeys((previous) => {
      if (expand && !previous.has(key)) return previous
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])
  return { keys, change }
}

type Exit = { focus: "trigger" | "composer"; resolve?: (ready: boolean) => void }

export function useManagedTreeView(mobile: boolean, ctrl: ReturnType<typeof useLaspHubController>) {
  const background = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const timeline = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const previousMode = useRef(mobile)
  const [phase, transition] = useReducer(nextSheetPhase, "closed")
  const exit = useRef<Exit | null>(null)
  const visible = mobile && phase !== "closed"
  const clients = useCollapsedKeys()
  const projects = useCollapsedKeys()
  const positions = useRef({ mobile: 0, desktop: 0 })
  const [location, setLocation] = useState<{ seq: number; id: string } | null>(null)
  const sequence = useRef(0)
  const consumed = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const { handleInstanceAction, setSettingsOpen, highlightedInstanceId } = ctrl

  const cancelHighlight = useCallback(() => {
    window.clearTimeout(timer.current)
    const state = useLaspHubStore.getState()
    if (state.highlightedInstanceId) state.setHighlightedInstanceId(null)
  }, [])

  const locate = useCallback((id: string) => {
    const state = useLaspHubStore.getState()
    const instance = state.instances.find((item) => item.instance_id === id && !item.deleted)
    if (!instance) return
    window.clearTimeout(timer.current)
    const seq = ++sequence.current
    clients.change(instance.client_id, true)
    projects.change(projectKey(instance.client_id, instance.workspace_path), true)
    setLocation({ seq, id })
    state.setHighlightedInstanceId(id)
    if (mobile) transition("open")
    timer.current = window.setTimeout(() => {
      if (sequence.current === seq && useLaspHubStore.getState().highlightedInstanceId === id) {
        cancelHighlight()
      }
    }, 2400)
  }, [mobile, clients.change, projects.change, cancelHighlight])

  useLayoutEffect(() => {
    if (location && location.id !== highlightedInstanceId) {
      window.clearTimeout(timer.current)
      setLocation(null)
    }
  }, [location, highlightedInstanceId])

  useLayoutEffect(() => () => {
    cancelHighlight()
    exit.current?.resolve?.(false)
    exit.current = null
  }, [cancelHighlight])

  const focusFallback = useCallback(() => trigger.current ?? timeline.current, [])
  useLayoutEffect(() => {
    if (mobile !== previousMode.current) {
      previousMode.current = mobile
      transition("discard")
      exit.current?.resolve?.(false)
      exit.current = null
      cancelHighlight()
      setLocation(null)
      if (mobile) setSettingsOpen(false)
      if (!document.querySelector('[aria-modal="true"]') && (!mobile || document.activeElement === document.body)) {
        focusFallback()?.focus({ preventScroll: true })
      }
    } else if (phase === "closed" && exit.current) {
      // Sheet layout cleanup has already removed inert. Never hand off during the fade.
      const pending = exit.current
      exit.current = null
      const target = pending.focus === "composer" ? composer.current : trigger.current
      target?.focus({ preventScroll: true })
      pending.resolve?.(true)
    }
  }, [mobile, phase, cancelHighlight, focusFallback, setSettingsOpen])

  const close = useCallback((pending: Exit = { focus: "trigger" }) => {
    if (exit.current) {
      pending.resolve?.(false)
      return
    }
    exit.current = pending
    cancelHighlight()
    transition("close")
  }, [cancelHighlight])

  const selectFilter = useCallback((id: string | null) => {
    if (exit.current) return
    const state = useLaspHubStore.getState()
    if (id && !state.instances.some((item) => item.instance_id === id && !item.deleted)) return
    state.setFilterInstanceId(state.filterInstanceId === id ? null : id)
    if (visible) close()
  }, [visible, close])

  const act = useCallback((action: InstanceAction, id: string) => {
    if (exit.current) return
    const beforeConfirm = visible
      ? () => new Promise<boolean>((resolve) => close({ focus: "trigger", resolve }))
      : undefined
    void handleInstanceAction(action, id, { beforeConfirm, focusFallback }).then((accepted) => {
      if (action !== "mention" || !accepted || !composer.current) return
      if (visible) close({ focus: "composer" })
      else composer.current.focus({ preventScroll: true })
    })
  }, [handleInstanceAction, close, focusFallback, visible])

  return {
    background, trigger, composer, timeline, visible, phase, transition, close, locate,
    tree: {
      clients: ctrl.clients, instances: ctrl.instances, hydrated: ctrl.hydrated, error: ctrl.errorMessage,
      filterInstanceId: ctrl.filterInstanceId, highlightedInstanceId, busyInstanceIds: ctrl.busyInstanceIds,
      collapsedClients: clients, collapsedProjects: projects, positions, location, consumed, selectFilter, act,
    },
  }
}

export type ManagedTreeView = ReturnType<typeof useManagedTreeView>
