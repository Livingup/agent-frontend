import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { after, before, test } from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createServer } from "vite"

let server
let model
let api
let panel
before(async () => {
  server = await createServer({
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  model = await server.ssrLoadModule("/src/features/context-compression/model/innerBrainPrompt.ts")
  api = await server.ssrLoadModule("/src/features/context-compression/api/contextCompressionApi.ts")
  panel = await server.ssrLoadModule("/src/features/context-compression/components/SystemSpecPanel.tsx")
})
after(async () => { await server?.close() })

const dto = {
  prompt_version: "global-version",
  prompt_text: "LEGACY_COMBINED_TEXT_MUST_NOT_RENDER",
  sections: [
    { tier: "t0", variant: "default", prompt_text: "T0_ONLY <script>not executable</script> {{child_task}}" },
    { tier: "t1", variant: "default", prompt_text: "T1_ONLY" },
    { tier: "t2", variant: "developer", prompt_text: "T2_DEVELOPER_ONLY" },
    { tier: "t2", variant: "special_user", prompt_text: "T2_SPECIAL_USER_ONLY" },
  ],
}

test("DTO mapping keeps four independent templates and never exposes merged text", () => {
  const detail = api.toInnerBrainPromptDetail(dto)
  assert.equal(detail.promptVersion, "global-version")
  assert.equal(detail.sections.length, 4)
  assert.equal("prompt_text" in detail, false)
  assert.equal(detail.sections[0].promptText, dto.sections[0].prompt_text)
  assert.deepEqual(model.COMPRESSION_PROMPT_TIERS.map((tier) => tier.id), ["t0", "t1", "t2"])
  assert.deepEqual(model.T2_PROMPT_VARIANTS.map((variant) => variant.id), ["developer", "special_user"])
})

test("tier and protocol selection returns exactly one original template", () => {
  const detail = api.toInnerBrainPromptDetail(dto)
  for (const section of detail.sections) {
    const variant = section.variant === "default" ? "developer" : section.variant
    assert.equal(model.selectPromptSection(detail, section.tier, variant), section)
  }
  assert.equal(model.selectPromptSection(detail, "t0", "special_user"), detail.sections[0])
  assert.equal(model.selectPromptSection(detail, "t1", "special_user"), detail.sections[1])
})

test("missing section or old backend does not fall back to another protocol or merged text", () => {
  const old = api.toInnerBrainPromptDetail({ prompt_version: "old", prompt_text: dto.prompt_text })
  assert.deepEqual(old.sections, [])
  assert.equal(model.selectPromptSection(old, "t0", "developer"), undefined)
  assert.equal(model.selectPromptSection(undefined, "t2", "special_user"), undefined)
  const detail = api.toInnerBrainPromptDetail({ ...dto, sections: dto.sections.slice(0, 3) })
  assert.equal(model.selectPromptSection(detail, "t2", "special_user"), undefined)
})

function renderPanel(data, error = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } })
  if (data) client.setQueryData(api.contextCompressionKeys.innerBrainPrompt, data)
  if (error) {
    const query = client.getQueryCache().build(client, { queryKey: api.contextCompressionKeys.innerBrainPrompt })
    query.setState({ status: "error", error: new Error("unavailable"), fetchStatus: "idle" })
  }
  try {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(panel.SystemSpecPanel)))
  } finally {
    client.clear()
  }
}

test("initial view renders T0 only, with escaped read-only source and global version", () => {
  const html = renderPanel(api.toInnerBrainPromptDetail(dto))
  assert.match(html, /T0_ONLY/)
  assert.match(html, /&lt;script&gt;not executable&lt;\/script&gt;/)
  assert.match(html, /\{\{child_task\}\}/)
  assert.match(html, /global-version/)
  assert.match(html, /aria-pressed="true"/)
  assert.equal((html.match(/<pre\b/g) ?? []).length, 1)
  for (const text of ["T1_ONLY", "T2_DEVELOPER_ONLY", "T2_SPECIAL_USER_ONLY", dto.prompt_text, "<textarea", "<script>"]) {
    assert.equal(html.includes(text), false, text)
  }
  assert.equal(html.includes('aria-label="T2 协议版本"'), false)
})

test("loading, empty and failed states are explicit with retry where appropriate", () => {
  assert.match(renderPanel(), /正在加载系统提示词/)
  const empty = renderPanel({ promptVersion: "old", sections: [] })
  assert.match(empty, /当前模板暂无内容/)
  assert.match(empty, /重新加载/)
  const failed = renderPanel(undefined, true)
  assert.match(failed, /无法加载系统提示词/)
  assert.match(failed, /重新加载/)
})
