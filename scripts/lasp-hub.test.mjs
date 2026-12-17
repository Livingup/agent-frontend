import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let rulesMod
let storeMod
let sanitizerMod

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  rulesMod = await viteServer.ssrLoadModule("/src/features/lasp-hub/model/laspHubRules.ts")
  storeMod = await viteServer.ssrLoadModule("/src/features/lasp-hub/model/laspHubStore.ts")
  sanitizerMod = await viteServer.ssrLoadModule("/src/shared/components/htmlSanitizer.ts")
})

after(async () => {
  await viteServer?.close()
})

const sampleClients = [
  {
    client_id: "cli-local",
    client_type: "spread-ai",
    capabilities: { can_create: true },
    agents: [{ agent_id: "coder", name: "Coder" }],
    online: true,
  },
  {
    client_id: "cli-remote",
    client_type: "antigravity",
    capabilities: { can_create: true },
    agents: [],
    online: false,
  },
]

const sampleInstances = [
  {
    instance_id: "inst-alpha-01",
    client_id: "cli-local",
    client_type: "spread-ai",
    agent_id: "coder",
    agent_name: "Coder",
    workspace_path: "G:\\project\\agent",
    nickname: "后端重构",
    active_epoch: 1,
    acked_seq: 3,
    state: "waiting_input",
    deleted: false,
  },
  {
    instance_id: "inst-beta-02",
    client_id: "cli-local",
    client_type: "spread-ai",
    agent_id: "qa",
    agent_name: "QA",
    workspace_path: "/srv/repos/demo-web/",
    nickname: null,
    active_epoch: 2,
    acked_seq: 0,
    state: "executing",
    deleted: false,
  },
]

test("Hub presentation: one layout decision, gesture thresholds and idempotent sheet transitions", async () => {
  const { isMobileHub, sheetGesture, nextSheetPhase, projectKey } =
    await viteServer.ssrLoadModule("/src/features/lasp-hub/model/laspHubPresentation.ts")
  for (const kind of ["electron-desktop", "desktop-web", "mobile-web"]) {
    for (const [width, coarse, expected] of [
      [360, false, true], [1023, false, true], [1024, false, false], [1024, true, true],
      [1025, true, false], [1440, false, false],
    ]) {
      assert.equal(isMobileHub(kind, width <= 1023, coarse && width <= 1024), kind === "mobile-web" || expected)
    }
  }
  assert.notEqual(projectKey("a::b", "c"), projectKey("a", "b::c"))
  assert.equal(sheetGesture(0, -32, false), "expand")
  assert.equal(sheetGesture(0, 32, false), "close")
  assert.equal(sheetGesture(0, 31, false), null)
  assert.equal(sheetGesture(80, -55, false), null)
  assert.equal(sheetGesture(0, 100, true), null)
  assert.equal(["open", "finish", "expand", "finish", "expand"].reduce(nextSheetPhase, "closed"), "full")
  for (const phase of ["opening", "half", "expanding", "full", "closing"]) {
    assert.equal(["close", "close", "finish"].reduce(nextSheetPhase, phase), "closed")
    assert.equal(["discard", "finish", "open", "finish"].reduce(nextSheetPhase, phase), "half")
  }
})

test("Instance actions re-evaluate client ownership, availability and execution state", () => {
  const { getInstanceActionAvailability: allowed } = rulesMod
  const client = sampleClients[0]
  for (const state of ["executing", "waiting_interaction", "waiting_input", "idle_empty", "disconnected"]) {
    const busy = state === "executing" || state === "waiting_interaction"
    const instance = { ...sampleInstances[0], state }
    assert.deepEqual(allowed(client, instance), { busy, mention: true, interrupt: busy, reset: true, delete: true })
    for (const offline of [undefined, { ...client, online: false }, { ...client, client_id: "other" }]) {
      assert.deepEqual(allowed(offline, instance), { busy, mention: false, interrupt: false, reset: false, delete: true })
    }
    assert.deepEqual(allowed(client, { ...instance, deleted: true }), {
      busy, mention: false, interrupt: false, reset: false, delete: false,
    })
  }
})

test("clientProductDisplayName returns clean product title without client hash ID", () => {
  assert.equal(rulesMod.clientProductDisplayName("antigravity", "antigravity-791f93ed"), "Antigravity")
  assert.equal(rulesMod.clientProductDisplayName("spread-ai", "spread-ai-991713ef"), "Spread AI")
  assert.equal(rulesMod.clientProductDisplayName("claude-code", "claude-code-abcd1234"), "Claude Code")
  assert.equal(rulesMod.clientProductDisplayName("codex", "codex-00112233"), "Codex")
  assert.equal(rulesMod.clientProductDisplayName("custom-runner", "custom-runner-12ab"), "Custom Runner")
})

test("extractLeadingAtQuery triggers only at very start for @ or / without body whitespace", () => {
  assert.equal(rulesMod.extractLeadingAtQuery("@"), "")
  assert.equal(rulesMod.extractLeadingAtQuery("/"), "")
  assert.equal(rulesMod.extractLeadingAtQuery("   @后端"), "后端")
  assert.equal(rulesMod.extractLeadingAtQuery("   /后端"), "后端")
  assert.equal(rulesMod.extractLeadingAtQuery("请看下 @后端重构"), null)
  assert.equal(rulesMod.extractLeadingAtQuery("请看下 /后端重构"), null)
  assert.equal(rulesMod.extractLeadingAtQuery("@后端重构 你好"), null)
  assert.equal(rulesMod.extractLeadingAtQuery("/后端重构 你好"), null)
})

test("resolveLeadingAtCommand enforces strict binary leading-@ or leading-/ vs router dispatch", () => {
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("@后端重构 修复 LASP 单测", sampleInstances),
    { mode: "direct", targetInstanceId: "inst-alpha-01", body: "修复 LASP 单测" },
  )
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("/后端重构 修复 LASP 单测", sampleInstances),
    { mode: "direct", targetInstanceId: "inst-alpha-01", body: "修复 LASP 单测" },
  )
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("@inst-alpha-01 检查 SSE", sampleInstances, "inst-alpha-01"),
    { mode: "direct", targetInstanceId: "inst-alpha-01", body: "检查 SSE" },
  )
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("检查 SSE", sampleInstances, "inst-alpha-01"),
    { mode: "direct", targetInstanceId: "inst-alpha-01", body: "检查 SSE" },
  )
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("请转发给 @后端重构 查下日志", sampleInstances),
    { mode: "router", targetInstanceId: null, body: "请转发给 @后端重构 查下日志" },
  )
  const invalid = rulesMod.resolveLeadingAtCommand("@unknown hello", sampleInstances)
  assert.equal(invalid.mode, "invalid_at")
})

test("buildClientProjectInstanceTree groups Client -> Project -> Instance cleanly", () => {
  assert.equal(rulesMod.shortWorkspaceName("G:\\project\\agent"), "agent")
  assert.equal(rulesMod.shortWorkspaceName("/srv/repos/demo-web/"), "demo-web")

  const tree = rulesMod.buildClientProjectInstanceTree(sampleClients, sampleInstances)
  assert.equal(tree.length, 2)
  assert.equal(tree[0].client.client_id, "cli-local")
  assert.equal(tree[0].projects.length, 2)
  assert.equal(tree[0].projects[0].short_name, "demo-web")
  assert.equal(tree[0].projects[1].short_name, "agent")
  assert.equal(tree[0].projects[1].instances[0].instance_id, "inst-alpha-01")
  assert.equal(rulesMod.filterAtMentionCandidates("demo-web", sampleInstances).length, 1)
})

test("laspHubStore enforces generation guard, deduplication, epoch isolation, and interaction resolution", () => {
  const store = storeMod.useLaspHubStore
  store.getState().resetAll()

  const staleGen = store.getState().bumpGeneration()
  store.getState().bumpGeneration()

  const baseSnapshot = {
    stream_id: "lasp-hub-global",
    event_stream_url: "/api/communication/streams/lasp-hub-global/events",
    settings: {
      router_llm_policy_group_id: "pol-1",
      api_key_configured: true,
      api_key_preview: "lasp_abc...xyz",
      require_api_key_on_loopback: false,
    },
    clients: sampleClients,
    instances: sampleInstances,
    messages: [
      {
        entry_id: "uplink:inst-alpha-01:1:1",
        role: "interaction",
        kind: "interaction_request",
        source: "agent",
        content: "选择方案",
        created_at: "2026-11-27T00:00:00Z",
        instance_id: "inst-alpha-01",
        epoch: 1,
        seq: 1,
        attachments: [],
        interaction_id: "int-1",
        interaction_options: ["A", "B"],
        interaction_resolved: false,
        routed_by_steward: false,
      },
    ],
    limits: { max_attachments_per_message: 4, max_attachment_total_bytes: 2 * 1024 * 1024 },
  }

  // Stale generation MUST be rejected
  assert.equal(store.getState().hydrateSnapshot(baseSnapshot, staleGen), false)
  assert.equal(store.getState().hydrated, false)

  const currentGen = store.getState().generation
  assert.equal(store.getState().hydrateSnapshot(baseSnapshot, currentGen), true)
  assert.equal(store.getState().hydrated, true)
  assert.equal(store.getState().messages.length, 1)

  // Duplicate append is ignored
  store.getState().appendMessage(baseSnapshot.messages[0])
  assert.equal(store.getState().messages.length, 1)

  // Interaction resolution flips flag in place
  store.getState().markInteractionResolved("inst-alpha-01", 1, "int-1")
  assert.equal(store.getState().messages[0].interaction_resolved, true)

  // Reset removes previous-epoch messages and updates epoch
  store.getState().resetInstanceEpoch({ ...sampleInstances[0], active_epoch: 2, state: "idle_empty" }, 1)
  assert.equal(store.getState().messages.length, 0)
  assert.equal(
    store.getState().instances.find((i) => i.instance_id === "inst-alpha-01").active_epoch,
    2,
  )

  store.getState().markInstanceDeleted("inst-alpha-01")
  assert.equal(
    store.getState().instances.some((i) => i.instance_id === "inst-alpha-01"),
    false,
  )
})

test("dispatch queue rules & store partition outbound vs waiting items, clear ephemeral errors, and protect re-edit boundary", () => {
  const mkDispatch = (overrides) => ({
    dispatch_id: "d-1",
    seq_no: 1,
    sub_index: 0,
    mode: "router",
    state: "queued",
    client_msg_id: "",
    raw_content: "msg",
    attachments: [],
    include_attachments: true,
    created_at: "2026-11-27T00:00:00Z",
    updated_at: "2026-11-27T00:00:00Z",
    ...overrides,
  })

  // Outbound vs waiting partition keeps queued-only in bottom tray & everything in-flight/failed in right stack
  const mixed = [
    mkDispatch({ dispatch_id: "d-wait-2", seq_no: 4, state: "queued" }),
    mkDispatch({
      dispatch_id: "d-fail-1",
      seq_no: 1,
      state: "send_failed",
      target_instance_id: "inst-alpha-01",
      target_client_type: "spread-ai",
      target_workspace_path: "G:/repos/agent",
      target_nickname: "后端重构",
    }),
    mkDispatch({ dispatch_id: "d-qsend-2", seq_no: 2, state: "queued_send", target_instance_id: "inst-alpha-01" }),
    mkDispatch({ dispatch_id: "d-rfail-3", seq_no: 3, state: "routing_failed" }),
  ]
  const { outbound, waiting } = rulesMod.partitionDispatchesForUi(mixed)
  assert.deepEqual(
    outbound.map((d) => d.dispatch_id),
    ["d-fail-1", "d-qsend-2", "d-rfail-3"],
  )
  assert.deepEqual(
    waiting.map((d) => d.dispatch_id),
    ["d-wait-2"],
  )
  assert.equal(rulesMod.formatDispatchTargetSummary(outbound[0]), "Spread AI · agent · 后端重构")
  assert.equal(
    rulesMod.formatDispatchTargetSummary(mkDispatch({ dispatch_id: "d-min", seq_no: 5, state: "sending", target_instance_id: "inst-1", target_client_type: "antigravity", target_nickname: "回信" })),
    "Antigravity · 回信",
  )

  // normalizeHubTextFormat supports html / markdown / plain_text with safe role defaults
  assert.equal(rulesMod.normalizeHubTextFormat("html", "assistant"), "html")
  assert.equal(rulesMod.normalizeHubTextFormat("TXT", "assistant"), "plain_text")
  assert.equal(rulesMod.normalizeHubTextFormat("md", "user"), "markdown")
  assert.equal(rulesMod.normalizeHubTextFormat(undefined, "assistant"), "markdown")
  assert.equal(rulesMod.normalizeHubTextFormat(undefined, "interaction"), "markdown")
  assert.equal(rulesMod.normalizeHubTextFormat(undefined, "user"), "plain_text")
  assert.equal(rulesMod.normalizeHubTextFormat("unknown_fmt", "assistant"), "markdown")

  // Store syncs dispatches, prunes orphan systemErrors on hydrateSnapshot, and resets systemErrors cleanly
  const store = storeMod.useLaspHubStore
  store.getState().resetAll()
  store.getState().upsertDispatch(mkDispatch({ dispatch_id: "d-live", seq_no: 10, state: "routing" }))
  store.getState().syncDispatchBatch("d-live", [
    mkDispatch({ dispatch_id: "d-live", seq_no: 10, sub_index: 0, state: "sending", target_instance_id: "inst-alpha-01" }),
    mkDispatch({ dispatch_id: "d-live-2", seq_no: 10, sub_index: 1, state: "queued_send", target_instance_id: "inst-beta-02" }),
  ])
  assert.deepEqual(
    store.getState().dispatches.map((d) => d.dispatch_id),
    ["d-live", "d-live-2"],
  )

  store.getState().appendSystemError({
    error_id: "err-1",
    dispatch_id: "d-live",
    stage: "send",
    error_code: "HOST_DISCONNECTED",
    message: "离线断连",
    target_instance_id: "inst-alpha-01",
    created_at: "2026-11-27T00:00:05Z",
  })
  store.getState().appendSystemError({
    error_id: "err-orphan",
    dispatch_id: "d-gone",
    stage: "routing",
    error_code: "LLM_ERROR",
    message: "502",
    created_at: "2026-11-27T00:00:06Z",
  })
  assert.equal(rulesMod.filterSystemErrorsByInstance(store.getState().systemErrors, "inst-alpha-01").length, 1)

  // Snapshot hydrate removes orphan errors while keeping active dispatch errors; clearSystemErrorsForDispatch removes exact error
  const snapGen = store.getState().generation
  store.getState().hydrateSnapshot({
    stream_id: "lasp-hub-global",
    event_stream_url: "/api/communication/streams/lasp-hub-global/events",
    settings: { router_llm_policy_group_id: null, api_key_configured: false, api_key_preview: "", require_api_key_on_loopback: false },
    clients: sampleClients,
    instances: sampleInstances,
    messages: [],
    dispatches: [mkDispatch({ dispatch_id: "d-live", seq_no: 10, state: "send_failed" })],
    limits: { max_attachments_per_message: 4, max_attachment_total_bytes: 2 * 1024 * 1024 },
  }, snapGen)
  assert.deepEqual(store.getState().systemErrors.map((e) => e.error_id), ["err-1"])
  store.getState().clearSystemErrorsForDispatch("d-live")
  assert.equal(store.getState().systemErrors.length, 0)
})

test("Shell header, Electron main singleton, redesigned UI boundaries, and router stay compliant", () => {
  const headerSource = readFileSync(
    path.join(projectRoot, "src/shared/layout/ShellHeaderActions.tsx"),
    "utf8",
  )
  const mainSource = readFileSync(path.join(projectRoot, "electron/main.mjs"), "utf8")
  const preloadSource = readFileSync(path.join(projectRoot, "electron/preload.cjs"), "utf8")
  const routerSource = readFileSync(path.join(projectRoot, "src/app/router.tsx"), "utf8")
  const pageSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/LaspHubPage.tsx"),
    "utf8",
  )
  const sidebarSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/ManagedTreeSidebar.tsx"),
    "utf8",
  )
  const composerSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/ComposerBar.tsx"),
    "utf8",
  )
  const modalSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/LaspHubSettingsModal.tsx"),
    "utf8",
  )
  const outboundSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/OutboundDispatchList.tsx"),
    "utf8",
  )
  const waitingSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/WaitingDispatchQueue.tsx"),
    "utf8",
  )
  const timelineSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/GroupChatTimeline.tsx"),
    "utf8",
  )
  const bubbleSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/MessageBubbleCard.tsx"),
    "utf8",
  )
  const questionCardSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/InteractionQuestionCard.tsx"),
    "utf8",
  )

  assert.match(headerSource, /runtimeSession\.authenticated\s*&&\s*!hideLaspHubEntry\s*&&\s*\(\s*isMobileShell\s*\?/)
  assert.match(headerSource, /href="\/lasp-hub"\s+target="spread-ai-lasp-hub"/)
  assert.match(headerSource, /aria-label="消息总台"/)
  assert.match(headerSource, /长按消息气泡图标在新标签页打开/)
  assert.doesNotMatch(headerSource, />\s*消息总台\s*</)
  assert.match(pageSource, /isMobileLayout\s*\?\s*\(\s*<MobileLaspHubHeader/)
  assert.doesNotMatch(pageSource, /返回对话|前往对话|window\.close\(|window\.opener/)
  assert.match(pageSource, /document\.title = "消息总台 · Spread AI"/)
  assert.match(mainSource, /win\.setTitle\("消息总台 · Spread AI"\)/)
  assert.match(headerSource, /window\.open\("\/lasp-hub",\s*"spread-ai-lasp-hub"\)/)
  assert.doesNotMatch(headerSource, /window\.open\("\/lasp-hub"[^)]*noreferrer/)

  assert.match(mainSource, /function showOrCreateLaspHubWindow\(\)/)
  assert.match(mainSource, /createMainWindow\("\/lasp-hub",\s*\{\s*primary:\s*false\s*\}\)/)
  assert.match(mainSource, /targetUrl\.pathname\s*===\s*"\/lasp-hub"/)
  assert.match(mainSource, /spread:open-main-window-route/)
  assert.match(preloadSource, /openMainWindowRoute/)

  assert.match(routerSource, /path:\s*"\/lasp-hub"/)

  // LASP Hub page & redesigned component invariants
  assert.match(pageSource, /<DesktopShellHeader/)
  assert.match(pageSource, /hideLaspHubEntry/)
  assert.doesNotMatch(pageSource, /CreateInstanceModal|新建受管实例|实时通道已连接/)
  assert.doesNotMatch(sidebarSource, /CreateInstance|新建|border-dashed/)
  const readComponent = (name) => readFileSync(path.join(projectRoot, `src/features/lasp-hub/components/${name}.tsx`), "utf8")
  const treeSource = readComponent("ManagedSessionTree")
  const sheetSource = readComponent("MobileSessionSheet")
  assert.match(treeSource, /clientProductDisplayName/)
  assert.match(treeSource, /lasp_hub\.session_tree/)
  assert.doesNotMatch(treeSource + sheetSource, /CreateInstance|新建|border-dashed|\.\.\/api\/laspHubApi/)
  assert.doesNotMatch(treeSource + bubbleSource, /title=\{[^\n}]*client_id/)
  assert.doesNotMatch(pageSource + sidebarSource, /lg:|useIsMobileRuntimeLayout|24dvh/)
  assert.match(sidebarSource, /w-\[300px\]/)
  assert.match(sidebarSource, /group-hover:flex/)
  assert.match(sheetSource, /aria-modal="true"/)
  assert.match(sheetSource, /role="menuitem"/)
  assert.match(timelineSource, /在会话状态中定位/)
  assert.doesNotMatch(composerSource, /\.\.\/api\/laspHubApi|<AtSign/)
  assert.match(composerSource, /onSelectRouterPolicy/)
  assert.match(modalSource, /createPortal/)
  assert.match(modalSource, /bg-app-surface/)
  assert.doesNotMatch(modalSource, /require_api_key_on_loopback|use_local_hub|router_llm_policy_group_id/)

  // Three-zone dispatch UI invariants: no re-edit on processed/failed right bubbles, neutral waiting queue flush with composer, no router bubbles
  assert.doesNotMatch(outboundSource, /Pencil|onReedit|\.\.\/api\/laspHubApi/)
  assert.match(outboundSource, /onRetry/)
  assert.match(outboundSource, /onCancel/)
  assert.match(waitingSource, /onReedit/)
  assert.match(waitingSource, /onCancel/)
  assert.match(waitingSource, /rounded-t-2xl border border-b-0/)
  assert.doesNotMatch(waitingSource, /app-danger-border|系统错误|\.\.\/api\/laspHubApi/)
  assert.match(composerSource, /flushTop/)
  assert.match(timelineSource, /OutboundDispatchList/)
  assert.match(timelineSource, /WaitingDispatchQueue/)
  assert.doesNotMatch(bubbleSource, /全局路由管家/)
  // User attribution header ("发往 · 产品 · 项目 · 会话") + shared RichMessageContent renderer + no cross-feature import
  assert.match(bubbleSource, /"发往"/)
  assert.match(bubbleSource, /"原端同步"/)
  assert.match(bubbleSource, /RichMessageContent/)
  assert.match(bubbleSource, /plainTextVariant="inline"/)
  assert.doesNotMatch(bubbleSource, /features\/chat/)

  // HTML sanitizer strips XSS vectors while keeping safe rich document markup
  const dirtyHtml = [
    '<article><h1>总结</h1><p>结果：<strong>通过</strong></p>',
    '<script>alert(1)</script>',
    '<iframe src="https://evil.example"></iframe>',
    '<svg onload="alert(2)"><circle /></svg>',
    '<img src="https://example.com/a.png" onerror="alert(3)" alt="预览">',
    '<a href="javascript:alert(4)" onclick="bad()">坏链接</a>',
    '<a href="https://example.com/doc" target="_blank">文档</a>',
    '</article>',
  ].join("")
  const safeHtml = sanitizerMod.sanitizeHtmlFragmentString(dirtyHtml)
  assert.match(safeHtml, /<article><h1>总结<\/h1><p>结果：<strong>通过<\/strong><\/p>/)
  assert.match(safeHtml, /<img src="https:\/\/example\.com\/a\.png" alt="预览">/)
  assert.match(safeHtml, /<a href="https:\/\/example\.com\/doc" target="_blank">文档<\/a>/)
  assert.doesNotMatch(safeHtml, /<script|<iframe|<svg|onerror=|onclick=|javascript:/i)

  // Interaction question card invariants: delegates from MessageBubbleCard, zero API imports, no border-l-4, opt-in skip
  assert.match(bubbleSource, /InteractionQuestionCard/)
  assert.doesNotMatch(questionCardSource, /\.\.\/api\/laspHubApi|border-l-4|themeClassNames\.badge/)
  assert.match(questionCardSource, /RichMessageContent/)
  assert.match(questionCardSource, /effectiveQuestionAllowSkip/)
  assert.match(questionCardSource, /computeInteractionDeadlineMs/)
  assert.match(questionCardSource, /interaction_answers/)
  assert.match(questionCardSource, /已超时作废|describeInteractionResolution/)
  assert.match(questionCardSource, /shouldShowSettledInteractionSummary/)
  assert.match(questionCardSource, /重新确认提交/)
  assert.match(questionCardSource, /跳过本题/)
})

test("structured interaction rules enforce single-select XOR write-in, dual-granularity skip, and store lifecycle", () => {
  const multiMsg = {
    entry_id: "uplink:inst-alpha-01:1:9",
    role: "interaction",
    kind: "interaction_request",
    source: "agent",
    content: "请确认以下两项",
    created_at: "2026-11-28T00:00:00Z",
    instance_id: "inst-alpha-01",
    epoch: 1,
    seq: 9,
    attachments: [],
    interaction_id: "int-multi-ui",
    interaction_options: ["A"],
    interaction_allow_skip: false,
    interaction_questions: [
      {
        question_id: "q1",
        prompt: "单选测试",
        is_multi_select: false,
        allow_write_in: true,
        allow_skip: null,
        options: [
          { option_id: "1", label: "选项一", description: "描述" },
          { option_id: "2", label: "选项二" },
        ],
      },
      {
        question_id: "q2",
        prompt: "多选 + 可跳过",
        is_multi_select: true,
        allow_write_in: true,
        allow_skip: true,
        options: [
          { option_id: "a", label: "M1" },
          { option_id: "b", label: "M2" },
        ],
      },
    ],
    interaction_resolved: false,
    routed_by_steward: false,
  }

  const questions = rulesMod.resolveInteractionQuestions(multiMsg)
  assert.equal(questions.length, 2)
  assert.equal(rulesMod.effectiveQuestionAllowSkip(questions[0], multiMsg.interaction_allow_skip), false)
  assert.equal(rulesMod.effectiveQuestionAllowSkip(questions[1], multiMsg.interaction_allow_skip), true)

  let draft = rulesMod.buildInitialInteractionDraft(questions)
  assert.equal(rulesMod.evaluateInteractionSubmissionReadiness(questions, false, draft).ready, false)

  // Single-select preset then typing custom text clears preset (mutual exclusion)
  draft = rulesMod.applyOptionSelectionChange(questions, draft, "q1", "1")
  assert.deepEqual(draft[0].selected_option_ids, ["1"])
  draft = rulesMod.applyWriteInTextChange(questions, draft, "q1", "自定义原因")
  assert.deepEqual(draft[0].selected_option_ids, [])
  assert.equal(draft[0].write_in_text, "自定义原因")
  // Re-clicking preset clears custom write-in
  draft = rulesMod.applyOptionSelectionChange(questions, draft, "q1", "2")
  assert.deepEqual(draft[0].selected_option_ids, ["2"])
  assert.equal(draft[0].write_in_text, null)

  // q1 has effectiveAllowSkip === false -> toggleQuestionSkip is a no-op
  draft = rulesMod.toggleQuestionSkip(questions, draft, "q1", false)
  assert.equal(draft[0].skipped, false)

  // q2 allows per-question skip and multi-select + write-in coexistence
  draft = rulesMod.applyOptionSelectionChange(questions, draft, "q2", "a")
  draft = rulesMod.applyOptionSelectionChange(questions, draft, "q2", "b")
  draft = rulesMod.applyWriteInTextChange(questions, draft, "q2", "补充")
  assert.deepEqual(draft[1].selected_option_ids, ["a", "b"])
  assert.equal(draft[1].write_in_text, "补充")
  assert.equal(rulesMod.evaluateInteractionSubmissionReadiness(questions, false, draft).ready, true)

  // Skipping q2 clears preset & write-in and remains ready
  draft = rulesMod.toggleQuestionSkip(questions, draft, "q2", false)
  assert.equal(draft[1].skipped, true)
  assert.deepEqual(draft[1].selected_option_ids, [])
  assert.equal(draft[1].write_in_text, null)
  const ready = rulesMod.evaluateInteractionSubmissionReadiness(questions, false, draft)
  assert.equal(ready.ready, true)
  assert.equal(ready.completedCount, 2)

  // Store cleans submission state on resolve and maps settled labels accurately
  const store = storeMod.useLaspHubStore
  store.getState().resetAll()
  store.getState().appendMessage(multiMsg)
  const key = rulesMod.buildInteractionKey("inst-alpha-01", 1, "int-multi-ui")
  store.getState().setInteractionSubmission(key, {
    phase: "unknown",
    requestId: "ir-test-1",
    lastAction: "submit",
    draftAnswers: draft,
  })
  assert.equal(store.getState().interactionSubmissions[key].phase, "unknown")
  store.getState().markInteractionResolved("inst-alpha-01", 1, "int-multi-ui", {
    resolution: "external",
    resolved_summary: "原端已处理",
  })
  assert.equal(store.getState().interactionSubmissions[key], undefined)
  assert.equal(store.getState().messages[0].interaction_resolved, true)
  assert.equal(store.getState().messages[0].interaction_resolution, "external")
  assert.equal(
    rulesMod.describeInteractionResolution("external", "原端已处理").statusLabel,
    "已在原端处理",
  )

  // Timeout semantics: -1 / null never auto-expire; positive timeout computes deadline & locks card on expiry
  const unlimTimedMsg = {
    created_at: "2020-01-01T00:00:00Z",
    interaction_timeout_seconds: -1,
    interaction_expires_at: null,
    interaction_resolved: false,
    interaction_resolution: null,
  }
  assert.equal(rulesMod.computeInteractionDeadlineMs(unlimTimedMsg), null)
  assert.equal(rulesMod.isInteractionTimedOut(unlimTimedMsg, Date.parse("2030-01-01T00:00:00Z")), false)

  const limitedMsg = {
    created_at: "2026-11-28T00:00:00Z",
    interaction_timeout_seconds: 60,
    interaction_expires_at: "2026-11-28T00:01:00Z",
    interaction_resolved: false,
    interaction_resolution: null,
  }
  assert.equal(rulesMod.computeInteractionDeadlineMs(limitedMsg), Date.parse("2026-11-28T00:01:00Z"))
  assert.equal(rulesMod.isInteractionTimedOut(limitedMsg, Date.parse("2026-11-28T00:00:30Z")), false)
  assert.equal(rulesMod.isInteractionTimedOut(limitedMsg, Date.parse("2026-11-28T00:01:05Z")), true)
  assert.equal(rulesMod.formatCountdownDuration(45_000), "00:45")
  assert.equal(rulesMod.describeInteractionResolution(null, null, true).statusLabel, "已超时作废")
  assert.equal(rulesMod.describeInteractionResolution("expired", "已过期").statusLabel, "已超时作废")

  // Settled summary footer is hidden when submitted answers are already shown inline
  const settledQuestions = [
    {
      question_id: "q1",
      prompt: "单选测试",
      is_multi_select: false,
      allow_write_in: true,
      allow_skip: true,
      options: [{ option_id: "1", label: "选项一" }],
    },
  ]
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary(
      "submitted",
      settledQuestions,
      [{ question_id: "q1", selected_option_ids: ["1"], write_in_text: null, skipped: false }],
      "选项一",
      false,
    ),
    false,
  )
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary(
      "submitted",
      settledQuestions,
      [{ question_id: "q1", selected_option_ids: [], write_in_text: "自定义回答", skipped: false }],
      "自定义回答",
      false,
    ),
    false,
  )
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary(
      "submitted",
      settledQuestions,
      [{ question_id: "q1", selected_option_ids: [], write_in_text: null, skipped: true }],
      "已跳过",
      false,
    ),
    false,
  )
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary("submitted", settledQuestions, [], "", false),
    false,
  )
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary("submitted", settledQuestions, [], "历史摘要", false),
    true,
  )
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary("skipped", settledQuestions, [], "已跳过", false),
    true,
  )
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary("external", settledQuestions, [], "原端已处理", false),
    true,
  )
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary("expired", settledQuestions, [], "已超时", true),
    true,
  )
  assert.equal(
    rulesMod.shouldShowSettledInteractionSummary(null, settledQuestions, [], null, true),
    true,
  )
})

test("global timeline upward pagination, delete cleanup, filtered outbound scoping, and no-error-message UI", () => {
  const timelineSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/GroupChatTimeline.tsx"),
    "utf8",
  )
  const outboundSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/OutboundDispatchList.tsx"),
    "utf8",
  )
  // Upward pagination only fires in unfiltered global mode and keeps Virtuoso firstItemIndex anchor; outbound keeps no error_message
  assert.match(timelineSource, /filterInstanceId === null/)
  assert.match(timelineSource, /Virtuoso/)
  assert.match(timelineSource, /firstItemIndex/)
  assert.match(timelineSource, /加载更早历史消息/)
  assert.equal(/#[0-9a-fA-F]{3,8}/.test(timelineSource), false, "No hardcoded hex colors in GroupChatTimeline")
  assert.doesNotMatch(outboundSource, /error_message|error_code/)

  const mkMsg = (entryId, instanceId = "inst-alpha-01", epoch = 1) => ({
    entry_id: entryId,
    role: "user",
    kind: "user_message",
    source: "hub_ui",
    content: entryId,
    created_at: "2026-11-28T00:00:00Z",
    instance_id: instanceId,
    epoch,
    attachments: [],
    interaction_options: [],
    interaction_allow_skip: false,
    interaction_resolved: false,
    routed_by_steward: false,
  })
  const mkDispatch = (overrides) => ({
    dispatch_id: "d-0",
    seq_no: 1,
    sub_index: 0,
    mode: "router",
    state: "queued",
    client_msg_id: "",
    raw_content: "raw",
    attachments: [],
    include_attachments: true,
    created_at: "2026-11-28T00:00:00Z",
    updated_at: "2026-11-28T00:00:00Z",
    ...overrides,
  })

  // Filtered outbound projection keeps matching target + unbound router dispatches while hiding other instances
  const partitioned = rulesMod.partitionDispatchesForUi(
    [
      mkDispatch({ dispatch_id: "d-wait", seq_no: 1, state: "queued" }),
      mkDispatch({ dispatch_id: "d-rfail", seq_no: 2, state: "routing_failed", target_instance_id: null }),
      mkDispatch({ dispatch_id: "d-alpha", seq_no: 3, state: "send_failed", target_instance_id: "inst-alpha-01" }),
      mkDispatch({ dispatch_id: "d-beta", seq_no: 4, state: "send_failed", target_instance_id: "inst-beta-02" }),
    ],
    "inst-alpha-01",
  )
  assert.deepEqual(partitioned.waiting.map((d) => d.dispatch_id), ["d-wait"])
  assert.deepEqual(partitioned.outbound.map((d) => d.dispatch_id), ["d-rfail", "d-alpha"])

  // Store pagination prepend & delete cleanup
  const store = storeMod.useLaspHubStore
  store.getState().resetAll()
  const gen = store.getState().generation
  store.getState().hydrateSnapshot(
    {
      stream_id: "lasp-hub-global",
      event_stream_url: "/api/communication/streams/lasp-hub-global/events",
      settings: { router_llm_policy_group_id: null, api_key_configured: false, api_key_preview: "", require_api_key_on_loopback: false },
      clients: sampleClients,
      instances: sampleInstances,
      messages: [mkMsg("m-orphan", null), mkMsg("m-3", "inst-alpha-01", 1), mkMsg("m-4", "inst-beta-02", 2)],
      message_page: { has_more: true, next_before_order_ns: 300, next_before_entry_id: "m-3" },
      dispatches: [
        mkDispatch({ dispatch_id: "d-wait", seq_no: 1, state: "queued" }),
        mkDispatch({ dispatch_id: "d-rfail", seq_no: 2, state: "routing_failed", target_instance_id: null }),
        mkDispatch({ dispatch_id: "d-alpha-fail", seq_no: 3, state: "send_failed", target_instance_id: "inst-alpha-01" }),
        mkDispatch({ dispatch_id: "d-beta-fail", seq_no: 4, state: "send_failed", target_instance_id: "inst-beta-02" }),
      ],
      limits: { max_attachments_per_message: 4, max_attachment_total_bytes: 2 * 1024 * 1024 },
    },
    gen,
  )
  assert.deepEqual(store.getState().messages.map((m) => m.entry_id), ["m-3", "m-4"])
  assert.equal(store.getState().messagePageHasMore, true)

  store.getState().prependMessagesPage(
    {
      messages: [mkMsg("m-1", "inst-alpha-01", 1), mkMsg("m-2", "inst-alpha-01", 1), mkMsg("m-3", "inst-alpha-01", 1)],
      has_more: false,
      next_before_order_ns: null,
      next_before_entry_id: null,
    },
    gen,
  )
  assert.deepEqual(store.getState().messages.map((m) => m.entry_id), ["m-1", "m-2", "m-3", "m-4"])
  assert.equal(store.getState().messagePageHasMore, false)

  // Deleting inst-alpha-01 clears its bubbles & bound failed dispatches while preserving unbound & inst-beta-02 items
  store.getState().markInstanceDeleted("inst-alpha-01")
  assert.deepEqual(store.getState().messages.map((m) => m.entry_id), ["m-4"])
  assert.deepEqual(
    store.getState().dispatches.map((d) => d.dispatch_id),
    ["d-wait", "d-rfail", "d-beta-fail"],
  )
})

test("routing clarification rules handle waiting_clarification partitioning, cascade client/agent pickers, and UI compliance", () => {
  const mkDispatch = (overrides) => ({
    dispatch_id: "d-1",
    seq_no: 1,
    sub_index: 0,
    mode: "router",
    state: "queued",
    client_msg_id: "",
    raw_content: "帮我建会话分析需求",
    attachments: [],
    include_attachments: true,
    created_at: "2026-11-29T00:00:00Z",
    updated_at: "2026-11-29T00:00:00Z",
    ...overrides,
  })

  const partitioned = rulesMod.partitionDispatchesForUi(
    [
      mkDispatch({ dispatch_id: "d-clr", seq_no: 1, state: "waiting_clarification", target_instance_id: null }),
      mkDispatch({ dispatch_id: "d-wait", seq_no: 2, state: "queued", target_instance_id: null }),
      mkDispatch({ dispatch_id: "d-send", seq_no: 3, state: "send_failed", target_instance_id: "inst-alpha-01" }),
    ],
    "inst-alpha-01",
  )
  assert.deepEqual(partitioned.clarifying.map((d) => d.dispatch_id), ["d-clr"])
  assert.deepEqual(partitioned.waiting.map((d) => d.dispatch_id), ["d-wait"])
  assert.deepEqual(partitioned.outbound.map((d) => d.dispatch_id), ["d-send"])

  const multiClients = [
    {
      client_id: "cli-spread",
      client_type: "spread-ai",
      capabilities: { can_create: true },
      agents: [
        { agent_id: "general", name: "通用助手" },
        { agent_id: "architect", name: "架构师" },
      ],
      online: true,
    },
    {
      client_id: "cli-ant",
      client_type: "antigravity",
      capabilities: { can_create: true },
      agents: [{ agent_id: "default", name: "Antigravity Agent" }],
      online: true,
    },
  ]
  const clrRequest = {
    clarification_id: "clr-123",
    reason: "未指定客户端、Agent 与工作目录",
    missing_fields: ["client_id", "agent_id", "workspace_path"],
    allow_new_instance: true,
    allow_custom_workspace: true,
    candidate_instances: [],
    candidate_clients: [
      {
        client_id: "cli-spread",
        client_type: "spread-ai",
        online: true,
        agents: multiClients[0].agents,
        known_workspaces: ["G:\\project\\agent"],
      },
      {
        client_id: "cli-ant",
        client_type: "antigravity",
        online: true,
        agents: multiClients[1].agents,
        known_workspaces: [],
      },
    ],
    workspace_suggestions: ["G:\\project\\agent"],
  }

  const draft0 = rulesMod.buildInitialClarificationDraft(clrRequest, multiClients)
  assert.equal(draft0.action, "create_instance")
  assert.equal(draft0.clientId, "")
  assert.equal(rulesMod.isClarificationDraftComplete(draft0), false)

  const completeDraft = {
    ...draft0,
    clientId: "cli-spread",
    agentId: "architect",
    workspacePath: "G:\\project\\agent",
  }
  assert.equal(rulesMod.isClarificationDraftComplete(completeDraft), true)

  const cardSrc = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/RoutingClarificationCard.tsx"),
    "utf8",
  )
  assert.equal(/#[0-9a-fA-F]{3,8}/.test(cardSrc), false, "No hardcoded hex colors in RoutingClarificationCard")
  assert.equal(/border-l-4/.test(cardSrc), false, "No border-l-4 decoration in RoutingClarificationCard")
  assert.match(cardSrc, /工具执行授权/)
  assert.match(cardSrc, /操作类型：/)
  assert.match(cardSrc, /目标会话：/)
  assert.match(cardSrc, /任务内容：/)
  assert.match(cardSrc, /工作目录：/)
  assert.match(cardSrc, /拒绝原因（选填）/)
  assert.match(cardSrc, /approve_tool/)
  assert.match(cardSrc, /reject_tool/)
  assert.match(cardSrc, /fixedAgentObj/)

  const wsOpts = rulesMod.collectWorkspaceOptionsForClient(
    {
      ...clrRequest,
      workspace_suggestions: ["G:\\project\\AIStudio2API"],
    },
    clrRequest.candidate_clients[0],
    [],
  )
  assert.deepEqual(wsOpts, ["G:\\project\\AIStudio2API", "G:\\project\\agent"])

  const composerSrc = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/ComposerBar.tsx"),
    "utf8",
  )
  const waitingSrc = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/WaitingDispatchQueue.tsx"),
    "utf8",
  )
  assert.match(composerSrc, /路由指令/)
  assert.match(composerSrc, /仅路由管家可见/)
  assert.match(composerSrc, /draftRestore\.router_instruction/)
  assert.doesNotMatch(waitingSrc, /仅路由指令|指令：/)
})

test("Scenario S5: laspHubStore enforces dual budget (count + bytes), preserves reading position across arrivals & reconnect, and performs O(1) dedupe + O(M+E) merge", () => {
  const store = storeMod.useLaspHubStore
  store.getState().resetAll()
  const gen = store.getState().generation

  const instances = [
    {
      instance_id: "inst-f6",
      client_id: "cli-1",
      client_type: "spread-ai",
      agent_id: "coder",
      agent_name: "Coder",
      workspace_path: "G:/repo/f6",
      active_epoch: 1,
      acked_seq: 0,
      state: "waiting_input",
      deleted: false,
    },
  ]
  const mkPagedMsg = (idx, content = `msg-${idx}`, orderNs = idx * 1000) => ({
    entry_id: `e-${idx}`,
    role: "assistant",
    kind: "assistant_message",
    source: "lasp_client",
    content,
    created_at: `2026-12-01T00:00:${String(idx % 60).padStart(2, "0")}Z`,
    order_ns: orderNs,
    instance_id: "inst-f6",
    epoch: 1,
    attachments: [],
    interaction_options: [],
    interaction_allow_skip: false,
    interaction_resolved: false,
    routed_by_steward: false,
  })
  const baseSnap = (messages, hasMore = false) => ({
    stream_id: "lasp-hub-global",
    event_stream_url: "/api/communication/streams/lasp-hub-global/events",
    settings: { router_llm_policy_group_id: null, api_key_configured: false, api_key_preview: "", require_api_key_on_loopback: false },
    clients: [],
    instances,
    messages,
    message_page: {
      has_more: hasMore,
      next_before_order_ns: messages[0]?.order_ns ?? null,
      next_before_entry_id: messages[0]?.entry_id ?? null,
    },
    dispatches: [],
    limits: { max_attachments_per_message: 4, max_attachment_total_bytes: 2 * 1024 * 1024 },
  })

  // 1. Dual byte budget trims HEAD on hydrateSnapshot even when message count is tiny (10 * 1MB chars > 8MB)
  const bigBody = "x".repeat(600_000) // ~1.2MB UTF-16 weight each -> max 6 fit in 8MB
  const bigMessages = Array.from({ length: 10 }, (_, idx) => mkPagedMsg(idx + 1, bigBody))
  store.getState().hydrateSnapshot(baseSnap(bigMessages, false), gen)
  const afterBigHydrate = store.getState()
  assert.ok(afterBigHydrate.messages.length < 10)
  assert.ok(afterBigHydrate.messagesApproxBytes <= storeMod.MAX_STORE_BYTES)
  assert.equal(afterBigHydrate.messagePageHasMore, true)
  assert.equal(afterBigHydrate.messageNextBeforeEntryId, afterBigHydrate.messages[0].entry_id)
  assert.equal(afterBigHydrate.messageNextBeforeOrderNs, afterBigHydrate.messages[0].order_ns)

  // 2. Reading-history mode: upward pagination shifts firstItemIndex down and evicts tail on byte overflow
  store.getState().setViewingHistory(true)
  const preIdx = store.getState().firstItemIndex
  const olderBig = [mkPagedMsg(0, bigBody, 50), mkPagedMsg(1, bigBody, 60)]
  store.getState().prependMessagesPage(
    { messages: olderBig, has_more: true, next_before_order_ns: 50, next_before_entry_id: "e-0" },
    gen,
  )
  const afterPrepend = store.getState()
  assert.equal(afterPrepend.firstItemIndex, preIdx - 2)
  assert.equal(afterPrepend.messages[0].entry_id, "e-0")
  assert.equal(afterPrepend.hasNewerUnloadedMessages, true)
  assert.ok(afterPrepend.messagesApproxBytes <= storeMod.MAX_STORE_BYTES)
  const anchorHeadId = afterPrepend.messages[0].entry_id
  const anchorLen = afterPrepend.messages.length

  // Realtime message arrives while detached in history -> unseen counter rises, messages window & firstItemIndex stay pinned
  store.getState().appendMessage(mkPagedMsg(99, "realtime-99", 99_000))
  assert.equal(store.getState().messages[0].entry_id, anchorHeadId)
  assert.equal(store.getState().messages.length, anchorLen)
  assert.equal(store.getState().unseenNewerMessageCount >= 1, true)
  assert.equal(store.getState().firstItemIndex, preIdx - 2)

  // SSE reconnect with preserveHistoryIfViewing keeps user's history window intact
  store.getState().hydrateSnapshot(
    baseSnap([mkPagedMsg(98, "reconn-98", 98_000), mkPagedMsg(99, "realtime-99", 99_000)], true),
    gen,
    { preserveHistoryIfViewing: true },
  )
  assert.equal(store.getState().messages[0].entry_id, anchorHeadId)
  assert.equal(store.getState().isViewingHistory, true)
  assert.equal(store.getState().hasNewerUnloadedMessages, true)

  // 3. Reconnect/continuous history within budget appends unseen newer messages cleanly without touching head
  store.getState().hydrateSnapshot(baseSnap([mkPagedMsg(10, "m10", 10_000), mkPagedMsg(11, "m11", 11_000)], true), gen)
  store.getState().setViewingHistory(true)
  store.getState().appendMessage(mkPagedMsg(12, "m12", 12_000))
  assert.equal(store.getState().hasNewerUnloadedMessages, false)
  assert.equal(store.getState().unseenNewerMessageCount, 1)
  assert.deepEqual(store.getState().messages.map((m) => m.entry_id), ["e-10", "e-11", "e-12"])
  // Continuous reconnect overlaps tail -> appends only m13 without discarding e-10..e-12
  store.getState().hydrateSnapshot(
    baseSnap([mkPagedMsg(12, "m12", 12_000), mkPagedMsg(13, "m13", 13_000)], true),
    gen,
    { preserveHistoryIfViewing: true },
  )
  assert.deepEqual(store.getState().messages.map((m) => m.entry_id), ["e-10", "e-11", "e-12", "e-13"])
  assert.equal(store.getState().hasNewerUnloadedMessages, false)
  assert.equal(store.getState().unseenNewerMessageCount, 2)

  // 4. Live tail head eviction (> MAX_STORE_MESSAGES) advances firstItemIndex & updates cursor from order_ns
  const seed = Array.from({ length: storeMod.MAX_STORE_MESSAGES }, (_, i) =>
    mkPagedMsg(i + 1, `short-${i + 1}`, (i + 1) * 100),
  )
  store.getState().hydrateSnapshot(baseSnap(seed, false), gen)
  assert.equal(store.getState().messages.length, storeMod.MAX_STORE_MESSAGES)
  // Duplicate entry_id is ignored in O(1) without eviction
  store.getState().appendMessage(seed[seed.length - 1])
  assert.equal(store.getState().messages.length, storeMod.MAX_STORE_MESSAGES)
  assert.equal(store.getState().firstItemIndex, storeMod.INITIAL_FIRST_ITEM_INDEX)
  // One genuinely new message evicts oldest item e-1 -> head is e-2, cursor updated, firstItemIndex += 1
  store.getState().appendMessage(mkPagedMsg(storeMod.MAX_STORE_MESSAGES + 1, "newest", 999_999))
  assert.equal(store.getState().messages.length, storeMod.MAX_STORE_MESSAGES)
  assert.equal(store.getState().messages[0].entry_id, "e-2")
  assert.equal(store.getState().firstItemIndex, storeMod.INITIAL_FIRST_ITEM_INDEX + 1)
  assert.equal(store.getState().messagePageHasMore, true)
  assert.equal(store.getState().messageNextBeforeEntryId, "e-2")
  assert.equal(store.getState().messageNextBeforeOrderNs, 200)

  // 5. Incremental ordered merge & firstItemIndex stability helpers
  const mA = mkPagedMsg(1, "A", 100)
  mA.created_at = "2026-12-01T00:00:01Z"
  const mB = mkPagedMsg(2, "B", 200)
  mB.created_at = "2026-12-01T00:00:05Z"
  const errMid = {
    error_id: "err-1",
    dispatch_id: "d-1",
    stage: "send",
    error_code: "ERR",
    message: "fail",
    created_at: "2026-12-01T00:00:03Z",
  }
  const merged = rulesMod.mergeTimelineItemsOrdered([mA, mB], [errMid])
  assert.deepEqual(
    merged.map((x) => (x.kind === "message" ? x.message.entry_id : x.error.error_id)),
    ["e-1", "err-1", "e-2"],
  )
  const m0 = mkPagedMsg(0, "Z", 50)
  m0.created_at = "2026-12-01T00:00:00Z"
  const prependedMerged = rulesMod.mergeTimelineItemsOrdered([m0, mA, mB], [errMid])
  assert.equal(
    rulesMod.resolveNextTimelineFirstItemIndex(1000, merged, prependedMerged, false, 1000),
    999,
  )
  assert.equal(
    rulesMod.resolveNextTimelineFirstItemIndex(999, prependedMerged, merged, false, 1000),
    1000,
  )
  assert.equal(
    rulesMod.resolveNextTimelineFirstItemIndex(999, prependedMerged, merged, true, 1000),
    1000,
  )

  store.getState().resetAll()
})

test("lasp-hub runtime monitoring tracks SSE apply, resync, page_load, timeline profiler, and low-cardinality gauges", async () => {
  const pageSrc = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/LaspHubPage.tsx"),
    "utf8",
  )
  const ctrlSrc = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/hooks/useLaspHubController.ts"),
    "utf8",
  )
  const coordSrc = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/runtime/laspHubEventCoordinator.ts"),
    "utf8",
  )
  assert.match(pageSrc, /PerformanceProfiler[^>]*id="lasp_hub\.timeline"/)
  assert.match(ctrlSrc, /registerGaugeProvider\("lasp-hub"/)
  assert.match(ctrlSrc, /lasp_hub\.store\.page_load/)
  assert.match(coordSrc, /measureSync\(\s*"lasp_hub\.sse\.apply_event"/)
  assert.match(coordSrc, /lasp_hub\.store\.resync/)

  const monMod = await viteServer.ssrLoadModule("/src/shared/performance/performanceMonitor.ts")
  const writes = []
  const mon = new monMod.PerformanceMonitor({
    enabled: true,
    sessionId: "lasp-hub-perf-test",
    release: "test",
    mode: "test",
    sink: async (records) => { writes.push(...records); return { ok: true } },
  })
  mon.observe("span", "lasp_hub.store.page_load", 14.5, {
    mode: "older",
    outcome: "ok",
    instance_id: "should-not-become-aggregate-dimension",
  })
  mon.observe("span", "lasp_hub.store.resync", 22.0, { mode: "reconnect", outcome: "ok" })
  mon.observe("span", "lasp_hub.sse.apply_event", 1.2, { event_type: "lasp.message.appended" })
  await mon.flush()

  const pageRec = writes.find((r) => r.name === "lasp_hub.store.page_load" && r.context?.outcome === "ok")
  assert.ok(pageRec, "page_load should retain outcome as an aggregate dimension")
  assert.equal(pageRec.context.mode, "older")
  assert.equal(pageRec.context.instance_id, undefined)

  const resyncRec = writes.find((r) => r.name === "lasp_hub.store.resync" && r.context?.mode === "reconnect")
  assert.ok(resyncRec)
  assert.equal(resyncRec.context.outcome, "ok")

  const sseRec = writes.find((r) => r.name === "lasp_hub.sse.apply_event" && r.context?.event_type === "lasp.message.appended")
  assert.ok(sseRec)
})

test("laspHubStore resetInstanceEpoch and upsertInstance purge all stale epochs and deleted sessions consistently", () => {
  const store = storeMod.useLaspHubStore
  store.getState().resetAll()
  const gen = store.getState().generation

  const baseInst = {
    instance_id: "inst-sync-1",
    client_id: "cli-1",
    client_type: "spread-ai",
    agent_id: "coder",
    agent_name: "默认Coder",
    workspace_path: "G:/repo",
    nickname: "自定义标题",
    task_summary: "正在执行的任务",
    active_epoch: 1,
    acked_seq: 2,
    state: "waiting_input",
    deleted: false,
  }
  const otherInst = {
    ...baseInst,
    instance_id: "inst-keep",
    nickname: "保留会话",
    task_summary: "独立任务",
  }

  store.getState().hydrateSnapshot(
    {
      stream_id: "lasp-hub-global",
      event_stream_url: "/api/communication/streams/lasp-hub-global/events",
      settings: {
        router_llm_policy_group_id: null,
        api_key_configured: false,
        api_key_preview: "",
        require_api_key_on_loopback: false,
      },
      clients: [],
      instances: [baseInst, otherInst],
      messages: [
        {
          entry_id: "m-ep1",
          role: "user",
          kind: "user_message",
          source: "native_app",
          content: "epoch 1 msg",
          created_at: "2026-12-01T00:00:00Z",
          instance_id: "inst-sync-1",
          epoch: 1,
          seq: 1,
          order_ns: 1,
          attachments: [],
          interaction_options: [],
          interaction_allow_skip: false,
          interaction_resolved: false,
          routed_by_steward: false,
        },
        {
          entry_id: "m-ep2",
          role: "assistant",
          kind: "assistant_message",
          source: "lasp_client",
          content: "epoch 2 msg",
          created_at: "2026-12-01T00:00:01Z",
          instance_id: "inst-sync-1",
          epoch: 2,
          seq: 1,
          order_ns: 2,
          attachments: [],
          interaction_options: [],
          interaction_allow_skip: false,
          interaction_resolved: false,
          routed_by_steward: false,
        },
        {
          entry_id: "m-keep",
          role: "user",
          kind: "user_message",
          source: "native_app",
          content: "other session",
          created_at: "2026-12-01T00:00:02Z",
          instance_id: "inst-keep",
          epoch: 1,
          seq: 1,
          order_ns: 3,
          attachments: [],
          interaction_options: [],
          interaction_allow_skip: false,
          interaction_resolved: false,
          routed_by_steward: false,
        },
      ],
      message_page: { has_more: false, next_before_order_ns: 1, next_before_entry_id: "m-ep1" },
      dispatches: [
        {
          dispatch_id: "d-del",
          seq_no: 1,
          sub_index: 0,
          mode: "direct",
          state: "queued_send",
          raw_content: "to deleted",
          target_instance_id: "inst-keep",
          created_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
      limits: { max_attachments_per_message: 4, max_attachment_total_bytes: 2 * 1024 * 1024 },
      latest_seq: 1,
    },
    gen,
  )
  store.getState().setInteractionSubmission("inst-sync-1:1:int-1", { status: "submitting" })
  store.getState().setInteractionSubmission("inst-sync-1:2:int-2", { status: "submitting" })

  // Multi-epoch jump reset (1 -> 3) clears nickname/task_summary & all epochs != 3
  const resetInst = {
    ...baseInst,
    nickname: null,
    task_summary: null,
    active_epoch: 3,
    acked_seq: 0,
    state: "idle_empty",
  }
  store.getState().resetInstanceEpoch(resetInst, 2)
  assert.equal(rulesMod.instanceDisplayName(resetInst), "默认Coder")
  assert.deepEqual(store.getState().messages.map((m) => m.entry_id), ["m-keep"])
  assert.equal(store.getState().interactionSubmissions["inst-sync-1:1:int-1"], undefined)
  assert.equal(store.getState().interactionSubmissions["inst-sync-1:2:int-2"], undefined)
  const storedReset = store.getState().instances.find((i) => i.instance_id === "inst-sync-1")
  assert.equal(storedReset?.nickname ?? null, null)
  assert.equal(storedReset?.task_summary ?? null, null)

  // upsertInstance with deleted: true cleans instance, messages, and bound dispatches
  store.getState().upsertInstance({ ...otherInst, deleted: true, state: "disconnected" })
  assert.equal(store.getState().instances.some((i) => i.instance_id === "inst-keep"), false)
  assert.equal(store.getState().messages.length, 0)
  assert.equal(store.getState().dispatches.length, 0)

  store.getState().resetAll()
})

test("Composer incoming file classification, cursor path insertion, Hub PDF viewer URL & Zero-Shared-Disk UI guardrails", () => {
  const plan = rulesMod.classifyComposerIncomingFiles(
    [
      { name: "shot.png", type: "image/png", size: 512 * 1024 },
      { name: "spec.pdf", type: "application/pdf", size: 1024 * 1024 },
      { name: "notes.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 2048 },
      { name: "huge.pdf", type: "application/pdf", size: 3 * 1024 * 1024 },
      { name: "second.webp", type: "image/webp", size: 100 * 1024 },
      { name: "third.jpg", type: "image/jpeg", size: 100 * 1024 },
      { name: "fourth.png", type: "image/png", size: 100 * 1024 },
      { name: "anim.gif", type: "image/gif", size: 50 * 1024 },
    ],
    {
      currentAttachmentCount: 0,
      currentAttachmentBytes: 0,
      maxAttachments: 4,
      maxAttachmentTotalBytes: 2 * 1024 * 1024,
    },
  )
  assert.deepEqual(plan.uploadableIndices, [0, 1, 4, 5])
  assert.deepEqual(plan.pathFallbackIndices, [2, 3, 6, 7])
  assert.deepEqual(plan.unsupportedIndices, [2, 7])
  assert.deepEqual(plan.quotaExceededIndices, [3, 6])
  assert.equal(plan.fallbackReason, "unsupported_or_oversized")

  const unsupportedOnlyPlan = rulesMod.classifyComposerIncomingFiles(
    [
      { name: "anim.gif", type: "image/gif", size: 10 * 1024 },
      { name: "readme.txt", type: "text/plain", size: 512 },
    ],
    {
      currentAttachmentCount: 0,
      currentAttachmentBytes: 0,
      maxAttachments: 4,
      maxAttachmentTotalBytes: 2 * 1024 * 1024,
    },
  )
  assert.deepEqual(unsupportedOnlyPlan.uploadableIndices, [])
  assert.deepEqual(unsupportedOnlyPlan.unsupportedIndices, [0, 1])
  assert.deepEqual(unsupportedOnlyPlan.quotaExceededIndices, [])

  const insStart = rulesMod.insertComposerTextAtRange("查看文件", "G:\\a\\b.py", 0, 0)
  assert.equal(insStart.text, "G:\\a\\b.py\n查看文件")
  const insMid = rulesMod.insertComposerTextAtRange("请检查再回复", "G:\\a\\b.py", 3, 3)
  assert.equal(insMid.text, "请检查\nG:\\a\\b.py\n再回复")
  const insEnd = rulesMod.insertComposerTextAtRange("请看：\n", "G:\\a\\b.py", 4, 4)
  assert.equal(insEnd.text, "请看：\nG:\\a\\b.py")

  assert.equal(
    rulesMod.buildHubPdfViewerPath("/api/lasp-hub/attachments/att-123/content", "设计稿.pdf"),
    "/pdf-viewer?src=%2Fapi%2Flasp-hub%2Fattachments%2Fatt-123%2Fcontent&name=%E8%AE%BE%E8%AE%A1%E7%A8%BF.pdf",
  )
  assert.equal(rulesMod.buildHubPdfViewerPath("https://example.com/a.pdf", "a.pdf"), null)
  assert.equal(rulesMod.buildHubPdfViewerPath("file:///C:/secret.pdf", "secret.pdf"), null)
  assert.equal(rulesMod.buildHubPdfViewerPath("/api/lasp-hub/attachments/../secret/content", "x.pdf"), null)
  assert.equal(rulesMod.buildHubPdfViewerPath("/api/file-resources/res-1/content", "x.pdf"), null)

  const composerSrc = readFileSync(path.join(projectRoot, "src/features/lasp-hub/components/ComposerBar.tsx"), "utf8")
  assert.match(composerSrc, /onPaste=\{handlePaste\}/)
  assert.match(composerSrc, /onDrop=\{handleDrop\}/)
  assert.match(composerSrc, /getFilePath/)
  assert.match(composerSrc, /quotaExceededIndices/)
  assert.doesNotMatch(composerSrc, /noticeMsg\s*&&[\s\S]*warningAlert/)

  const bubbleSrc = readFileSync(path.join(projectRoot, "src/features/lasp-hub/components/MessageBubbleCard.tsx"), "utf8")
  assert.match(bubbleSrc, /buildHubPdfViewerPath/)
  assert.match(bubbleSrc, /openPdfWindow/)
  assert.match(bubbleSrc, /HubImagePreviewDialog/)
  assert.match(bubbleSrc, /HubLocalPathConfirmDialog/)
  assert.match(bubbleSrc, /onLocalFileLinkClick=/)
  assert.match(bubbleSrc, /role="dialog"/)
  assert.doesNotMatch(bubbleSrc, /resolveLocalImageUrl/)
  assert.doesNotMatch(bubbleSrc, /<a[\s\S]*?<img/)

  const interactionSrc = readFileSync(path.join(projectRoot, "src/features/lasp-hub/components/InteractionQuestionCard.tsx"), "utf8")
  assert.match(interactionSrc, /HubLocalPathConfirmDialog/)
  assert.match(interactionSrc, /onLocalFileLinkClick=/)

  const localPathDialogSrc = readFileSync(path.join(projectRoot, "src/features/lasp-hub/components/HubLocalPathConfirmDialog.tsx"), "utf8")
  assert.equal(/#[0-9a-fA-F]{3,8}/.test(localPathDialogSrc), false, "No hardcoded hex colors in HubLocalPathConfirmDialog")
  assert.match(localPathDialogSrc, /在本机打开/)
  assert.match(localPathDialogSrc, /复制路径/)
  assert.match(localPathDialogSrc, /openSystemPath/)

  const pdfViewerSrc = readFileSync(path.join(projectRoot, "src/features/chat/components/PdfViewerPage.tsx"), "utf8")
  assert.match(pdfViewerSrc, /ALLOWED_HUB_PDF_SRC_RE/)
})
