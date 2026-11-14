import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let executionModule
let timelineUiStoreModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  executionModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/executionProcess.ts")
  timelineUiStoreModule = await viteServer.ssrLoadModule("/src/features/chat/model/timelineUiStore.ts")
})

after(async () => {
  await viteServer?.close()
})

function llmEvent(type, seq, llmCallId, llmRequestId, extra = {}) {
  return {
    seq,
    type,
    message_id: `msg-${seq}`,
    created_at: `2026-01-01T00:00:${String(seq).padStart(2, "0")}.000Z`,
    payload: {
      llm_call_id: llmCallId,
      llm_request_id: llmRequestId,
      provider_id: "provider-1",
      binding_id: "binding-1",
      model_alias: "kimi-k3.1-pro",
      ...extra,
    },
  }
}

test("normalizeLlmRequestCost and formatCnyAmount validate and format CNY to 4 decimal places", () => {
  assert.deepEqual(
    executionModule.normalizeLlmRequestCost({
      currency: "CNY",
      total: 1.2,
      input: 0.56,
      output: 0.34,
      cache_creation: 0.12,
      cache_read: 0.18,
    }),
    {
      currency: "CNY",
      total: 1.2,
      input: 0.56,
      output: 0.34,
      cache_creation: 0.12,
      cache_read: 0.18,
    },
  )
  assert.equal(executionModule.formatCnyAmount(1.2), "1.2000")
  assert.equal(executionModule.formatCnyAmount(0.0033), "0.0033")
  assert.equal(executionModule.formatCnyAmount(0), "0.0000")
  assert.equal(executionModule.normalizeLlmRequestCost(null), undefined)
  assert.equal(executionModule.normalizeLlmRequestCost(undefined), undefined)
  assert.equal(executionModule.normalizeLlmRequestCost({ total: -0.01, input: 0, output: 0, cache_creation: 0, cache_read: 0 }), undefined)
})

test("llm.response.completed persists cost in execution_process metadata and clears or hides when null", () => {
  let pricedMeta = executionModule.normalizeExecutionProcessMetadata({})
  const pricedCost = {
    currency: "CNY",
    total: 1.2,
    input: 0.56,
    output: 0.34,
    cache_creation: 0.12,
    cache_read: 0.18,
  }
  pricedMeta = executionModule.reduceExecutionProcessMetadata(
    pricedMeta,
    llmEvent("llm.request.started", 1, "call-cost", "req-cost"),
  )
  // Stream-level completed arrives without cost first; authoritative service completed arrives with cost.
  pricedMeta = executionModule.reduceExecutionProcessMetadata(
    pricedMeta,
    llmEvent("llm.response.completed", 2, "call-cost", "req-cost", {
      attempt_count: 1,
      assistant_part_count: 1,
      thinking_part_count: 0,
      tool_use_part_count: 0,
    }),
  )
  pricedMeta = executionModule.reduceExecutionProcessMetadata(
    pricedMeta,
    llmEvent("llm.response.completed", 3, "call-cost", "req-cost", {
      attempt_count: 1,
      assistant_part_count: 1,
      thinking_part_count: 0,
      tool_use_part_count: 0,
      cost: pricedCost,
    }),
  )

  const iterations = executionModule.parseExecutionProcessIterations(pricedMeta)
  assert.equal(iterations.length, 1)
  assert.deepEqual(iterations[0].llm.cost, pricedCost)

  // Normalized reload (e.g. from persisted DB metadata) preserves cost.
  const reloadedMeta = executionModule.normalizeExecutionProcessMetadata(pricedMeta)
  const reloadedIterations = executionModule.parseExecutionProcessIterations(reloadedMeta)
  assert.deepEqual(reloadedIterations[0].llm.cost, pricedCost)

  // Starting a retry/fallback attempt clears stale cost; authoritative completed with cost: null keeps it hidden.
  let fallbackMeta = executionModule.reduceExecutionProcessMetadata(
    pricedMeta,
    llmEvent("llm.request.started", 4, "call-cost", "req-fallback-unpriced", { retry_index: 1, attempt_count: 2 }),
  )
  fallbackMeta = executionModule.reduceExecutionProcessMetadata(
    fallbackMeta,
    llmEvent("llm.response.completed", 5, "call-cost", "req-fallback-unpriced", {
      attempt_count: 2,
      assistant_part_count: 1,
      thinking_part_count: 0,
      tool_use_part_count: 0,
      cost: null,
    }),
  )
  const fallbackIterations = executionModule.parseExecutionProcessIterations(fallbackMeta)
  assert.equal(fallbackIterations[0].llm.cost, undefined)
})

test("unpriced model completed event emits null cost and produces undefined view cost", () => {
  let metadata = executionModule.normalizeExecutionProcessMetadata({})
  metadata = executionModule.reduceExecutionProcessMetadata(
    metadata,
    llmEvent("llm.request.started", 1, "call-free", "req-free"),
  )
  metadata = executionModule.reduceExecutionProcessMetadata(
    metadata,
    llmEvent("llm.response.completed", 2, "call-free", "req-free", {
      attempt_count: 1,
      assistant_part_count: 1,
      thinking_part_count: 0,
      tool_use_part_count: 0,
      cost: null,
    }),
  )
  const iterations = executionModule.parseExecutionProcessIterations(metadata)
  assert.equal(iterations[0].llm.cost, undefined)
})

test("timelineUiStore updates latestTimelineFingerprint when cost arrives", () => {
  const scopeId = "scope-cost-fp"
  const sceneId = "scene-cost-fp"
  const agentInstanceId = "agent-cost-fp"
  const store = timelineUiStoreModule.useTimelineUiStore.getState()
  store.clearScene(sceneId)

  const blockBefore = {
    kind: "execution",
    messageId: "exec-1",
    sourceMessageId: "exec-1",
    createdAt: "2026-01-01T00:00:01.000Z",
    round: 1,
    iteration: {
      id: "iter-1",
      llm: {
        id: "call-1",
        status: "completed",
        label: "响应结束",
        durationMs: 1200,
        responseStarted: true,
        thinkingStarted: false,
        thinkingCompleted: false,
        contentStarted: false,
        contentCompleted: false,
      },
      tools: [],
    },
  }
  store.hydrateBlocks(scopeId, sceneId, agentInstanceId, [blockBefore], "hot")
  const fpBefore = timelineUiStoreModule.useTimelineUiStore.getState().scopes[scopeId].latestFingerprint

  const blockAfter = {
    ...blockBefore,
    iteration: {
      ...blockBefore.iteration,
      llm: {
        ...blockBefore.iteration.llm,
        cost: { currency: "CNY", total: 1.2, input: 0.56, output: 0.34, cache_creation: 0.12, cache_read: 0.18 },
      },
    },
  }
  store.hydrateBlocks(scopeId, sceneId, agentInstanceId, [blockAfter], "hot")
  const fpAfter = timelineUiStoreModule.useTimelineUiStore.getState().scopes[scopeId].latestFingerprint

  assert.notEqual(fpBefore, fpAfter)
  store.clearScene(sceneId)
})

test("extractLlmCostTokenBreakdown matches backend billing rules across protocols and fallbacks", () => {
  const { extractLlmCostTokenBreakdown } = executionModule

  assert.deepEqual(
    extractLlmCostTokenBreakdown(
      {
        input_tokens: 10000,
        output_tokens: 450,
        total_tokens: 10450,
        cached_tokens: 6000,
        cache_creation_tokens: 1500,
        reasoning_tokens: 120,
      },
      "openai_responses",
    ),
    {
      input: 2500,
      output: 450,
      cache_creation: 1500,
      cache_read: 6000,
    },
  )

  assert.deepEqual(
    extractLlmCostTokenBreakdown(
      {
        input_tokens: 10000,
        output_tokens: 450,
        total_tokens: 10450,
        cached_tokens: 6000,
        cache_creation_tokens: 1500,
        reasoning_tokens: 120,
      },
      "gemini_generate_content",
    ),
    {
      input: 2500,
      output: 570,
      cache_creation: 1500,
      cache_read: 6000,
    },
  )

  assert.deepEqual(
    extractLlmCostTokenBreakdown({
      input_tokens: 5000,
      output_tokens: 1000,
      input_tokens_details: { cached_tokens: 3000 },
      output_tokens_details: { reasoning_tokens: 400 },
    }),
    {
      input: 2000,
      output: 1000,
      cache_creation: 0,
      cache_read: 3000,
    },
  )

  assert.deepEqual(
    extractLlmCostTokenBreakdown({
      prompt_tokens: 100,
      completion_tokens: 20,
      cached_tokens: 150,
    }),
    {
      input: 0,
      output: 20,
      cache_creation: 0,
      cache_read: 150,
    },
  )

  assert.equal(extractLlmCostTokenBreakdown(undefined), undefined)
  assert.equal(extractLlmCostTokenBreakdown(null), undefined)
  assert.equal(extractLlmCostTokenBreakdown({}), undefined)
})

test("parseExecutionProcessIterations computes costTokens from token_usage and updates api_format across fallback attempts", () => {
  const { normalizeExecutionProcessMetadata, parseExecutionProcessIterations, reduceExecutionProcessMetadata } = executionModule

  const baseEvent = {
    seq: 1,
    created_at: "2026-11-14T00:00:00.000Z",
    agent_instance_id: "inst-1",
    message_id: "msg-cost-tok-1",
  }

  let metadata = normalizeExecutionProcessMetadata({ round_index: 1, iteration: 1 })
  metadata = reduceExecutionProcessMetadata(metadata, {
    ...baseEvent,
    type: "llm.request.started",
    payload: {
      llm_call_id: "llm-call-tok-1",
      llm_request_id: "llm-call-tok-1:candidate-0:key-0:retry-0",
      provider_id: "google",
      binding_id: "gemini",
      model_alias: "gemini-3.8-flash",
      api_format: "gemini_generate_content",
      tool_count: 1,
      api_key_count: 1,
    },
  })
  metadata = reduceExecutionProcessMetadata(metadata, {
    ...baseEvent,
    seq: 2,
    type: "llm.response.completed",
    payload: {
      llm_call_id: "llm-call-tok-1",
      llm_request_id: "llm-call-tok-1:candidate-0:key-0:retry-0",
      provider_id: "google",
      binding_id: "gemini",
      model_alias: "gemini-3.8-flash",
      attempt_count: 1,
      assistant_part_count: 1,
      thinking_part_count: 0,
      tool_use_part_count: 0,
      token_usage: {
        input_tokens: 12000,
        output_tokens: 300,
        total_tokens: 12500,
        cached_tokens: 4000,
        reasoning_tokens: 200,
      },
      cost: {
        currency: "CNY",
        total: 0.14,
        input: 0.1,
        output: 0.03,
        cache_creation: 0,
        cache_read: 0.01,
      },
    },
  })

  const normalized = normalizeExecutionProcessMetadata(metadata)
  const firstIterations = parseExecutionProcessIterations(normalized)
  assert.deepEqual(firstIterations[0].llm.costTokens, {
    input: 8000,
    output: 500,
    cache_creation: 0,
    cache_read: 4000,
  })

  // Fallback attempt switching to openai_responses clears previous cost/costTokens while in flight
  metadata = reduceExecutionProcessMetadata(normalized, {
    ...baseEvent,
    seq: 3,
    type: "llm.request.started",
    payload: {
      llm_call_id: "llm-call-tok-1",
      llm_request_id: "llm-call-tok-1:candidate-1:key-0:retry-0",
      candidate_index: 1,
      provider_id: "openai",
      binding_id: "gpt",
      model_alias: "gpt-6-astra",
      api_format: "openai_responses",
      tool_count: 1,
      api_key_count: 1,
    },
  })
  const midRetryIterations = parseExecutionProcessIterations(metadata)
  assert.equal(midRetryIterations[0].llm.cost, undefined)
  assert.equal(midRetryIterations[0].llm.costTokens, undefined)

  metadata = reduceExecutionProcessMetadata(metadata, {
    ...baseEvent,
    seq: 4,
    type: "llm.response.completed",
    payload: {
      llm_call_id: "llm-call-tok-1",
      llm_request_id: "llm-call-tok-1:candidate-1:key-0:retry-0",
      candidate_index: 1,
      provider_id: "openai",
      binding_id: "gpt",
      model_alias: "gpt-6-astra",
      attempt_count: 1,
      assistant_part_count: 1,
      thinking_part_count: 0,
      tool_use_part_count: 0,
      token_usage: {
        input_tokens: 12000,
        output_tokens: 300,
        total_tokens: 12300,
        cached_tokens: 4000,
        cache_creation_tokens: 1000,
        reasoning_tokens: 200,
      },
      cost: {
        currency: "CNY",
        total: 0.2,
        input: 0.12,
        output: 0.04,
        cache_creation: 0.03,
        cache_read: 0.01,
      },
    },
  })
  const fallbackIterations = parseExecutionProcessIterations(metadata)
  assert.deepEqual(fallbackIterations[0].llm.costTokens, {
    input: 7000,
    output: 300,
    cache_creation: 1000,
    cache_read: 4000,
  })
})

