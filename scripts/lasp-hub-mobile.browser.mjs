// node scripts/lasp-hub-mobile.browser.mjs — Chromium smoke test; no real Runtime or account.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as delay } from "node:timers/promises"

const clients = [{ client_id: "fixture", client_type: "spread-ai", capabilities: {}, agents: [], online: true }]
const instances = Array.from({ length: 25 }, (_, i) => ({
  instance_id: `test-${i}`, client_id: "fixture", client_type: "spread-ai", agent_id: "coder",
  agent_name: "Coder", workspace_path: "/demo", nickname: `项目助手 ${i + 1}`, active_epoch: 1,
  acked_seq: 1, state: "waiting_input", deleted: false,
}))
const snapshot = {
  stream_id: "lasp-hub-global", event_stream_url: "/api/communication/streams/lasp-hub-global/events",
  clients, instances, latest_seq: 1, settings: { router_llm_policy_group_id: "demo-policy" },
  limits: { max_attachments_per_message: 4, max_attachment_total_bytes: 2097152 },
  message_page: { has_more: false }, dispatches: [],
  messages: [{
    entry_id: "uplink:test-0:1:1", instance_id: "test-0", epoch: 1, seq: 1, kind: "message",
    role: "assistant", source: "agent", content: "项目进度已更新", text_format: "plain_text",
    created_at: "2026-01-01T00:00:00Z", attachments: [], routed_by_steward: false,
  }],
}
const agent = {
  instance_id: "a", task_id: "test", thread_id: "thread", agent_definition_id: "coder",
  current_working_directory: "/demo", status: "waiting_input", pending_user_messages: [], pending_user_message_count: 0,
}
const conversation = [{
  bubble_id: "demo-chat", agent_instance_id: "a", scene_id: "s", role: "user", status: "completed",
  sort_order: 1, text: "请检查项目进度。", text_format: "plain_text", channel: "web", metadata: {},
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  interaction_options: [], interaction_state: "none",
}]
const responses = {
  "/api/agent-runtime/scenes/s/attach": {
    mode: "resumed", task: { task_id: "test", root_agent_instance_id: "a", agent_instance_ids: ["a"] },
    root_agent_instance: agent, agent_instances: [agent], parent_child_relations: [],
    communication_stream_id: "fixture-chat", event_stream_url: "/api/communication/streams/fixture-chat/events",
    client_session_id: "fixture-session", active_client_count: 1,
  },
  "/api/auth/status": { auth_required: true, bootstrap_required: false, configured: true },
  "/api/auth/me": { authenticated: true, account: { username: "demo" } },
  "/api/runtime-bootstrap/status": { ready: true },
  "/api/workspaces/tree": { path: "/demo", name: "demo", type: "folder", children: [] },
  "/api/scene/projects/open-or-create": { project_id: "p", name: "demo" },
  "/api/lasp-hub/snapshot": snapshot,
  "/api/llm-registry/execution-policies": [{ policy_group_id: "demo-policy", name: "团队默认长名称策略组用于检验窄屏溢出" }],
}

if (!process.versions.electron) {
  const { createServer } = await import("vite")
  const { default: electron } = await import("electron")
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const appDir = await mkdtemp(path.join(tmpdir(), "hub-mobile-"))
  const streams = new Set()
  let seq = 1
  let interrupts = 0
  let resets = 0
  const server = await createServer({
    root, logLevel: "error", server: { host: "127.0.0.1", port: 49385, strictPort: false },
    plugins: [{
      name: "hub-mobile-fixture",
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          const route = req.url.split("?")[0]
          if (!route.startsWith("/api/")) return next()
          if (route.endsWith("/events")) {
            res.writeHead(200, { "Content-Type": "text/event-stream" })
            res.write(": connected\n\n")
            if (route === snapshot.event_stream_url) {
              streams.add(res)
              res.once("close", () => streams.delete(res))
            }
            return
          }
          res.setHeader("Content-Type", "application/json")
          if (route === "/api/fixture/busy") {
            const instance = { ...instances[0], state: "executing" }
            const data = JSON.stringify({ seq: ++seq, type: "lasp.instance.updated", payload: { instance } })
            for (const stream of streams) stream.write(`event: communication.message\ndata: ${data}\n\n`)
            res.end("{}")
            return
          }
          if (route === "/api/fixture/counts") {
            res.end(JSON.stringify({ interrupts, resets }))
            return
          }
          if (route === "/api/lasp-hub/instances/test-0/interrupt") {
            interrupts++
            setTimeout(() => res.end(JSON.stringify({ instance: { ...instances[0], state: "executing" } })), 800)
            return
          }
          if (route === "/api/lasp-hub/instances/test-0/reset") resets++
          if (route === "/api/agent-runtime/scenes/s/chat-bubbles") {
            const params = new URL(req.url, "http://127.0.0.1").searchParams
            const before = params.has("before_sort_order") ? Number(params.get("before_sort_order")) : null
            const limit = Number(params.get("limit") ?? 50)
            const messages = conversation.filter(item => before === null || item.sort_order < before)
            res.end(JSON.stringify({ messages: messages.slice(0, limit), limit, before_sort_order: before }))
            return
          }
          res.end(JSON.stringify(responses[route] ?? []))
        })
      },
    }],
  })
  try {
    await server.listen()
    // Electron includes the app name in its UA: do not accidentally force mobile layout at desktop widths.
    await writeFile(path.join(appDir, "package.json"), JSON.stringify({ name: "hub-fixture", type: "module", main: "main.mjs" }))
    await writeFile(path.join(appDir, "main.mjs"), await readFile(fileURLToPath(import.meta.url)))
    const env = { ...process.env, HUB_ORIGIN: `http://127.0.0.1:${server.httpServer.address().port}` }
    delete env.ELECTRON_RUN_AS_NODE
    process.exitCode = await new Promise((resolve, reject) => {
      const child = spawn(electron, [appDir], { env, stdio: "inherit" })
      child.once("error", reject)
      child.once("exit", (code) => resolve(code ?? 1))
    })
  } finally {
    await server.close()
    await rm(appDir, { recursive: true, force: true })
  }
} else {
  const { app, BrowserWindow } = await import("electron")
  const origin = process.env.HUB_ORIGIN
  const evalIn = (win, code) => win.webContents.executeJavaScript(code, true)
  async function wait(win, condition) {
    for (let i = 0; i < 200; i++) {
      if (await evalIn(win, condition)) return
      await delay(60)
    }
    throw Error(`${condition}: ${await evalIn(win, 'document.body.innerText.slice(0,600)')}`)
  }
  const options = (width, height) => ({
    width, height, useContentSize: true, show: false, frame: false,
    webPreferences: { partition: 'hub-fixture', sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false },
  })
  async function checkSheet(win, width, height) {
    const run = (code) => evalIn(win, code)
    const trigger = `document.querySelector('header button[aria-haspopup=dialog]')`
    const dialog = `document.querySelector('[role=dialog][aria-modal=true]')`
    const close = `document.querySelector('button[aria-label=关闭会话状态]')`
    const menu = `${dialog}.querySelector('[role=menu]')`
    const list = `${dialog}.querySelector('section').parentElement`
    const row = `${dialog}.querySelector('button[aria-pressed]')`
    const more = `${dialog}.querySelector('button[aria-haspopup=menu]')`
    const open = async () => {
      await run(`${trigger}.click()` )
      await wait(win, `!!${close} && getComputedStyle(${dialog}).transform === 'none'`)
    }
    const closed = async () => wait(win, `!${close} && !document.querySelector('[inert]')`)
    const button = (name) => `[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(name)})`
    const click = (name) => run(`${button(name)}.click()`)
    await run(`window.originalList=document.querySelector('[data-virtuoso-scroller]'); void 0`)
    await open()
    assert.ok(await run(`${list}.scrollHeight > ${list}.clientHeight`))
    assert.equal(await run(`document.activeElement === ${close}`), true)
    assert.ok(await run(`Math.abs(${dialog}.getBoundingClientRect().height - innerHeight/2) < 1`))
    assert.ok(await run(`[...${dialog}.querySelectorAll('button')].every(b=>b.offsetWidth>=44 && b.offsetHeight>=44)`))
    await run(`${list}.scrollTop=450; ${close}.click()`)
    await closed()
    assert.equal(await run(`document.activeElement === ${trigger}`), true)
    assert.equal(await run(`window.originalList === document.querySelector('[data-virtuoso-scroller]')`), true)
    if (width !== 360) return
    await open()
    assert.equal(await run(`${list}.scrollTop`), 450)
    await run(`${list}.scrollTop = 0; ${dialog}.querySelector('button[title="/demo"]').click()`)
    await run(`${dialog}.querySelector('button[title="Spread AI"]').click(); ${close}.click()`)
    await closed()
    for (let repeat = 0; repeat < 2; repeat++) {
      await run(`[...document.querySelectorAll('[data-virtuoso-scroller] *')].find(node=>node.innerText==='项目进度已更新' && !node.childElementCount).dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`)
      await wait(win, `!!${button('在会话状态中定位')}`)
      await click('在会话状态中定位')
      await wait(win, `!!${close} && getComputedStyle(${dialog}).transform === 'none'`)
      assert.ok(await run(`${row}.parentElement.classList.contains('ring-2') && ${row}.getBoundingClientRect().top >= ${list}.getBoundingClientRect().top && ${row}.getBoundingClientRect().bottom <= innerHeight`))
      if (!repeat) {
        await run(`${list}.scrollTop=600; ${close}.click()`)
        await closed()
      }
    }
    await run(`${more}.click()`)
    assert.deepEqual(await run(`[...${menu}.querySelectorAll('button')].map(b=>[b.innerText,b.disabled])`),
      [['@ 此会话',false],['中断',true],['结束并重置',false],['删除',false]])
    await run(`${row}.click()`)
    assert.ok(await run(`!${menu} && ${row}.ariaPressed === 'false'`))
    await run(`${more}.click()`)
    await click('结束并重置')
    await wait(win, `!${close} && !!${button('取消')} && !!${button('结束并重置')}`)
    await run(`fetch('/api/fixture/busy').then(r=>r.json())`)
    await delay(150)
    await click('结束并重置')
    await wait(win, `document.body.innerText.includes('会话状态已变化')`)
    await open()
    await run(`${more}.click()`)
    await click('中断')
    await run(`${more}.click()`)
    assert.ok(await run(`${button('中断')}.disabled`))
    await run(`${button('中断')}.click()`)
    await wait(win, `!${button('中断')}.disabled`)
    assert.deepEqual(await run(`fetch('/api/fixture/counts').then(r=>r.json())`), { interrupts: 1, resets: 0 })
    await click('@ 此会话')
    await closed()
    assert.ok(await run(`document.activeElement.tagName === 'TEXTAREA' && document.querySelector('input[aria-label*=路由指令]').disabled`))
    await open()
    await run(`${dialog}.querySelectorAll('button[aria-pressed]')[1].click()`)
    await closed()
    assert.ok(await run(`!!${button('恢复全部群聊')} && document.querySelector('input[aria-label*=路由指令]').disabled`))
    await open()
    await click('恢复全部')
    await closed()
    await open()
    await run(`${more}.click()`)
    win.setContentSize(1024, 768)
    await wait(win, `!!document.querySelector('aside') && !${close} && !${trigger} && !document.querySelector('[inert]')`)
    assert.ok(await run(`document.activeElement.getAttribute('aria-label') === '群聊消息'`))
    win.setContentSize(width, height)
    await wait(win, `!!${trigger} && !${dialog} && !document.querySelector('aside')`)
    await run(`document.querySelector('button[aria-label*=取消]').click()`)
    console.log('OK sheet state, repeated context locate, filter and pin, confirmation revalidation over SSE, command exclusion, mode switch')
  }

  async function check() {
    const win = new BrowserWindow(options(320, 640))
    win.webContents.session.webRequest.onBeforeRequest((details, cb) => {
      cb({ cancel: /^https?:/.test(details.url) && !details.url.startsWith(`${origin}/`) })
    })
    win.webContents.on("console-message", (details) => {
      if (details.level === "error") console.log(details.message.slice(0, 200))
    })
    const entry = 'document.querySelector(`a[href="/lasp-hub"]`)'
    await win.loadURL(`${origin}/chat`)
    await wait(win, 'document.querySelector("input[type=password]") !== null')
    assert.equal(await evalIn(win, `!!${entry}`), false)
    await evalIn(win, `localStorage.setItem("spread-ai.runtime-access-token", "test-only")`)
    await win.loadURL(`${origin}/chat`)
    await wait(win, `!!${entry}`)
    assert.equal(await evalIn(win, `${entry}.innerText`), "")
    await evalIn(win, `(() => {
      const open = window.open
      window.open = () => null
      try { ${entry}.click() } finally { window.open = open }
    })()`)
    await wait(win, 'document.body.innerText.includes("请允许弹出窗口")')
    console.log("OK login gate, no-project entry and blocked popup guidance")
    await win.loadURL(`${origin}/chat`)
    await wait(win, `!!${entry}`)
    await evalIn(win, `(async () => {
      const { useWorkspaceUiStore } = await import('/src/features/chat/model/workspaceStore.ts')
      useWorkspaceUiStore.getState().setCurrentWorkspace({ name: 'demo', path: '/demo' })
    })()`)
    await wait(win, '!!document.querySelector("header [aria-label=在新标签页打开]")')
    await evalIn(win, `(async () => {
      const { useChatStore } = await import('/src/features/chat/model/chatStore.ts')
      const store = useChatStore.getState()
      store.openScene('s', '较长的项目场景名称以检验横向滚动')
      store.setAgentInstance('s', { instance_id: 'a', task_id: 'test', agent_definition_id: 'coder',
        current_working_directory: '/demo', status: 'waiting_input', pending_user_messages: [], pending_user_message_count: 0 })
      store.setComposerDraft('s', '未发送的对话草稿', 'a')
      window.testStore = useChatStore
    })()`)
    const draft = `window.testStore.getState().scenes.s.composerDraftsByAgentInstanceId.a`
    await wait(win, `[...document.querySelectorAll('textarea')].some(node => node.value === '未发送的对话草稿')`)
    assert.equal(await evalIn(win, draft), "未发送的对话草稿")
    await wait(win, 'document.body.innerText.includes("请检查项目进度。")')
    for (const [width, height] of [[320, 640], [360, 640], [375, 812], [390, 844], [393, 851], [1023, 768], [1024, 768], [1360, 820]]) {
      const mobile = width < 768
      win.setContentSize(width, height)
      win.webContents.setWindowOpenHandler(() => ({ action: "allow", overrideBrowserWindowOptions: options(width, height) }))
      const action = mobile ? entry : 'document.querySelector(`button[aria-label="消息总台"]`)'
      await wait(win, `!!${action}`)
      const icon = await evalIn(win, `(() => {
        const node = ${action}
        return { text: node.innerText.trim(), name: node.getAttribute('aria-label'), title: node.title,
          svg: !!node.querySelector('svg.lucide-messages-square'), right: node.getBoundingClientRect().right }
      })()`)
      console.log('ICON', JSON.stringify(icon))
      assert.ok(icon.right > 0 && icon.right <= width && icon.svg)
      assert.equal(icon.name, "消息总台")
      assert.equal(icon.title, "消息总台")
      assert.equal(icon.text, "")
      const started = Date.now()
      const opened = new Promise((resolve) => win.webContents.once("did-create-window", (child) => resolve(child)))
      await evalIn(win, `${action}.click()`)
      const hub = await opened
      await wait(hub, 'document.body.innerText.includes("项目进度已更新") && !!document.querySelector("textarea")')
      const measured = await evalIn(hub, `(() => {
        const textarea = document.querySelector('textarea')
        const send = [...document.querySelectorAll('button')].find(b => b.innerText === '发送')
        const select = document.querySelector('select[aria-label*=路由管家]')
        const scroll = document.querySelector('aside > div:last-child')
        const timeline = document.querySelector('[data-virtuoso-scroller]')
        return { width: innerWidth, title: document.title, header: document.querySelector('header').innerText,
          scrollWidth: document.documentElement.scrollWidth, height: innerHeight, inputBottom: textarea.getBoundingClientRect().bottom,
          messages: timeline?.clientHeight, treeScrolls: scroll && scroll.scrollHeight > scroll.clientHeight,
          aside: document.querySelector('aside')?.getBoundingClientRect().width,
          trigger: !!document.querySelector('header button[aria-haspopup=dialog]'),
          sheet: !!document.querySelector('[role=dialog]'),
          clash: select.getBoundingClientRect().right > send.getBoundingClientRect().left,
          returnLink: document.querySelector('header a[href="/chat"]')?.innerText }
      })()`)
      console.log(JSON.stringify({ ...measured, openMs: Date.now() - started }))
      assert.equal(measured.title, "消息总台 · Spread AI")
      assert.equal(measured.width, width)
      assert.equal(measured.scrollWidth, width)
      assert.ok(measured.messages > 0 && measured.inputBottom < height)
      assert.equal(measured.sheet, false)
      if (width <= 1023) {
        assert.ok(!/Settings|Tools|接入凭据/.test(measured.header))
        assert.equal(measured.returnLink, undefined)
        assert.doesNotMatch(measured.header, /返回对话|前往对话/)
        assert.equal(measured.aside, undefined)
        assert.equal(measured.trigger, true)
        await checkSheet(hub, width, height)
      } else {
        assert.match(measured.header, /接入凭据/)
        assert.equal(measured.trigger, false)
        assert.equal(measured.aside, 300)
        assert.ok(measured.treeScrolls)
      }
      assert.doesNotMatch(await evalIn(win, 'document.body.innerText'), /历史记录检查失败|instance_id|发生错误|读取失败/)
      if ([375, 1360].includes(width) && process.env.HUB_SCREENSHOTS) {
        for (const [name, page] of [["chat", win], ["hub", hub]]) {
          await writeFile(path.join(process.env.HUB_SCREENSHOTS, `${name}-${width}.png`), (await page.webContents.capturePage()).toPNG())
        }
      }
      await evalIn(hub, `document.querySelector('textarea').focus()`)
      await hub.webContents.insertText('未发送的总台草稿')
      win.webContents.focus()
      assert.equal(await evalIn(win, draft), "未发送的对话草稿")
      assert.equal(win.webContents.getURL(), `${origin}/chat`)
      assert.ok(await evalIn(win, `[...document.querySelectorAll('textarea')].some(node => node.value === '未发送的对话草稿')`))
      assert.ok(await evalIn(win, 'document.body.innerText.includes("请检查项目进度。")'))
      hub.webContents.focus()
      assert.equal(await evalIn(hub, `document.querySelector('textarea').value`), '未发送的总台草稿')
      assert.equal(hub.webContents.getURL(), `${origin}/lasp-hub`)
      assert.equal(measured.clash, false)
      hub.destroy() // fixture teardown; the application never closes the tab.
    }
    win.setContentSize(375, 812)
    await win.loadURL(`${origin}/lasp-hub`)
    await wait(win, '!!document.querySelector("textarea")')
    assert.doesNotMatch(await evalIn(win, 'document.body.innerText'), /返回对话|前往对话/)
    console.log("OK direct visit, two independent pages and drafts, desktop Web unchanged")
  }
  void app.whenReady().then(async () => {
    const watchdog = setTimeout(() => app.exit(2), 90000)
    try {
      await check()
      clearTimeout(watchdog)
      app.exit(0)
    } catch (error) {
      console.error(error)
      app.exit(1)
    }
  })
}
