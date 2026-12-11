import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const component = (name) => readFileSync(path.join(projectRoot, "src/features/chat/components", name), "utf8")

let viteServer
let markdownRenderer
let markdownCache

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  markdownRenderer = await viteServer.ssrLoadModule("/src/features/chat/components/markdownStaticRenderer.tsx")
  markdownCache = await viteServer.ssrLoadModule("/src/features/chat/components/markdownRenderCache.ts")
})

after(async () => {
  markdownCache?.clearMarkdownRenderCache()
  await viteServer?.close()
})

test("Worker-safe static Markdown renderer preserves GFM and blocks raw HTML without a window", () => {
  const html = markdownRenderer.renderStaticMarkdownHtml([
    "# Title",
    "",
    "**bold** and ~~old~~",
    "",
    "- [x] one",
    "- two",
    "",
    "| Name | Value |",
    "| --- | --- |",
    "| a | b |",
    "",
    "[safe](https://example.com)",
    "",
    "[unsafe](javascript:alert(1))",
    "",
    "[entity](javascript&colon;alert(1))",
    "",
    "[numeric](javascript&#58;alert(1))",
    "",
    "![unsafe image](javascript:alert(1))",
    "",
    "[local](/project/example.ts)",
    "",
    "[file link](file:///G:/project/engelish-talk/src/modules/voice-coach/store/coach.store.test.ts#L149-L170)",
    "",
    "[drive link](G:/project/agent/README.md)",
    "",
    "![unsafe file image](file:///C:/secret.png)",
    "",
    "```html",
    "<a href=\"https://example.com\">code sample</a>",
    "```",
    "",
    "<span>inline</span>",
    "",
    "<script>alert(1)</script>",
  ].join("\n"))
  assert.match(html, /<h1>Title<\/h1>/)
  assert.match(html, /<strong>bold<\/strong>/)
  assert.match(html, /<del>old<\/del>/)
  assert.match(html, /<table>/)
  assert.match(html, /type="checkbox"/)
  assert.match(html, /href="https:\/\/example.com"/)
  assert.match(html, /href="\/project\/example\.ts"/)
  assert.match(html, /href="file:\/\/\/G:\/project\/engelish-talk\/src\/modules\/voice-coach\/store\/coach\.store\.test\.ts#L149-L170"/)
  assert.match(html, /title="本地路径: G:\\project\\engelish-talk\\src\\modules\\voice-coach\\store\\coach\.store\.test\.ts"/)
  assert.match(html, /href="G:\/project\/agent\/README\.md"/)
  assert.doesNotMatch(html, /src="file:\/\/\//)
  assert.match(html, /&lt;a href=&quot;https:\/\/example.com&quot;&gt;/)
  assert.doesNotMatch(html, /javascript(?::|&colon;|&#58;|&#x3a;)|<script|<span/i)
})

test("Markdown cache supports worker-safe peek and write-through without invoking a render factory", () => {
  markdownCache.clearMarkdownRenderCache()
  assert.equal(markdownCache.getCachedMarkdownRenderCacheHtml("worker-key"), null)
  markdownCache.setMarkdownRenderCacheHtml("worker-key", "<p>cached</p>")
  assert.equal(markdownCache.getCachedMarkdownRenderCacheHtml("worker-key"), "<p>cached</p>")
  let factoryCalls = 0
  const html = markdownCache.getOrCreateMarkdownRenderCacheHtml("worker-key", () => {
    factoryCalls += 1
    return "<p>unexpected</p>"
  })
  assert.equal(html, "<p>cached</p>")
  assert.equal(factoryCalls, 0)
})

test("Markdown cache scopes isolate scene tabs, overwrite streaming slots in place, and release only closed tabs", () => {
  markdownCache.clearMarkdownRenderCache()
  const keyA1 = markdownCache.createMarkdownRenderCacheKey({ ownerId: "msg-a", slot: "chat-content", text: "chunk 1" })
  const keyA2 = markdownCache.createMarkdownRenderCacheKey({ ownerId: "msg-a", slot: "chat-content", text: "chunk 1+2" })
  const keyB1 = markdownCache.createMarkdownRenderCacheKey({ ownerId: "msg-b", slot: "chat-content", text: "scene b" })

  markdownCache.setMarkdownRenderCacheHtml(keyA1, "<p>chunk 1</p>", "scene-a")
  markdownCache.setMarkdownRenderCacheHtml(keyA2, "<p>chunk 1+2</p>", "scene-a")
  markdownCache.setMarkdownRenderCacheHtml(keyB1, "<p>scene b</p>", "scene-b")

  assert.equal(markdownCache.getCachedMarkdownRenderCacheHtml(keyA1, "scene-a"), null)
  assert.equal(markdownCache.getCachedMarkdownRenderCacheHtml(keyA2, "scene-a"), "<p>chunk 1+2</p>")
  assert.equal(markdownCache.getMarkdownRenderCacheSize("scene-a"), 1)
  assert.equal(markdownCache.getCachedMarkdownRenderCacheHtml(keyB1, "scene-b"), "<p>scene b</p>")

  markdownCache.clearMarkdownRenderCacheScope("scene-a")
  assert.equal(markdownCache.getCachedMarkdownRenderCacheHtml(keyA2, "scene-a"), null)
  assert.equal(markdownCache.getCachedMarkdownRenderCacheHtml(keyB1, "scene-b"), "<p>scene b</p>")
})

test("Markdown rendering pipeline avoids 8KB threshold and DOMParser sanitization while keeping HTML format sanitized", () => {
  const richContent = readFileSync(path.join(projectRoot, "src/shared/components/RichMessageContent.tsx"), "utf8")
  const coordinator = readFileSync(path.join(projectRoot, "src/features/chat/runtime/chatEventCoordinator.ts"), "utf8")
  assert.equal(richContent.includes("LONG_MARKDOWN_WORKER_THRESHOLD"), false)
  assert.equal(richContent.includes("LONG_MARKDOWN_WORKER_DELAY_MS"), false)
  assert.ok(richContent.includes("MarkdownHtmlContent"))
  assert.ok(richContent.includes("dangerouslySetInnerHTML"))
  assert.ok(coordinator.includes("clearMarkdownRenderCacheScope(sceneId)"))
})

test("rendering hot paths keep local draft, non-reactive scroll restore, and bounded overscan safeguards", () => {
  const composer = component("Composer.tsx")
  const useComposerDraft = readFileSync(path.join(projectRoot, "src/features/chat/hooks/useComposerDraft.ts"), "utf8")
  const messageList = component("MessageList.tsx")
  const chatPage = component("ChatPage.tsx")
  assert.ok(composer.includes("useComposerDraft(sceneId, agentInstanceId)"))
  assert.equal(composer.includes("const value = useChatStore"), false)
  assert.ok(composer.includes("onBlur={flushDraft}"))
  assert.ok(composer.includes("onCompositionStart={beginComposition}"))
  assert.ok(composer.includes("onCompositionEnd={(event) => endComposition(event.currentTarget.value)}"))
  assert.equal(composer.includes("onInput={(event) => updateComposerDraft"), false)
  assert.ok(useComposerDraft.includes("isComposingRef"))
  assert.ok(useComposerDraft.includes("endComposition"))
  assert.ok(messageList.includes("const savedScrollState = useMemo("))
  assert.equal(messageList.includes("const savedScrollState = useChatPanelUiStore((state)"), false)
  assert.ok(messageList.includes("VIRTUOSO_INCREASE_VIEWPORT_BY = { top: 400, bottom: 600 }"))
  assert.ok(chatPage.includes("composerTextAreaRef.current?.value ?? persistedDraft"))
})
