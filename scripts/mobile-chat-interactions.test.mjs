import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const component = (name) => readFileSync(path.join(projectRoot, "src/features/chat/components", name), "utf8")
const mobileView = component("MobileChatView.tsx")
const workspaceTree = component("WorkspaceTree.tsx")
const workspacePanel = component("ChatWorkspacePanel.tsx")
const chatPage = component("ChatPage.tsx")

let viteServer
let composerText

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  composerText = await viteServer.ssrLoadModule("/src/features/chat/model/composerText.ts")
})

after(async () => {
  await viteServer?.close()
})

test("workspace path insertion uses the same newline and cursor rules as Composer drop", () => {
  assert.deepEqual(composerText.insertTextBlockAtRange("", "/repo/a.ts", 0, 0), {
    text: "/repo/a.ts",
    cursorPosition: 10,
  })
  assert.deepEqual(composerText.insertTextBlockAtRange("question", "/repo/a.ts", 8, 8), {
    text: "question\n/repo/a.ts",
    cursorPosition: 19,
  })
  assert.equal(composerText.insertTextBlockAtRange("beforeafter", "/repo/a.ts", 6, 6).text, "before\n/repo/a.ts\nafter")
})

test("mobile execution reuses TimelinePane so the problem-list tab is available", () => {
  assert.match(mobileView, /<TimelinePane/)
  assert.match(mobileView, /taskId={sceneTaskId}/)
  assert.match(mobileView, /presentation="full"/)
  assert.doesNotMatch(mobileView, /ExecutionMonitorPanel/)
})

test("workspace tree permits two-axis touch panning and provides long-press plus explicit copy", () => {
  assert.match(workspaceTree, /touch-pan-x touch-pan-y overflow-auto/)
  assert.match(workspaceTree, /onPointerDown={handleTouchPointerDown}/)
  assert.match(workspaceTree, /onPointerMove={handleTouchPointerMove}/)
  assert.match(workspaceTree, /550\)/)
  assert.match(workspaceTree, /复制 \$\{node\.name\} 路径到对话/)
  assert.match(workspaceTree, /Math\.hypot\(event\.clientX - start\.x, event\.clientY - start\.y\) > 10/)
})

test("mobile workspace copies through the shared parent action and returns to chat", () => {
  assert.match(workspacePanel, /onCopyPaths={onCopyPaths}/)
  assert.match(mobileView, /onCopyWorkspacePathsToComposer\(paths\)/)
  assert.match(mobileView, /setMobilePanel\("chat"\)/)
  assert.match(chatPage, /insertTextBlockAtRange\(currentDraft, normalizedPaths\.join\("\\n"\)/)
  assert.match(chatPage, /setComposerDraft\(activeSceneId, result\.text, agentInstance\.instance_id\)/)
})
