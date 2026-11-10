import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import vm from "node:vm"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

test("production Markdown Worker loads and renders without DOM globals", async () => {
  const assetsDir = path.join(projectRoot, "dist", "assets")
  const workerFile = readdirSync(assetsDir).find((name) =>
    /^markdownRender\.worker-.*\.js$/.test(name),
  )
  assert.ok(workerFile, "build must emit the Markdown Worker bundle")

  const messages = []
  const workerScope = {
    postMessage(message) { messages.push(message) },
  }
  const context = vm.createContext({ console, self: workerScope })
  const bundlePath = path.join(assetsDir, workerFile)
  vm.runInContext(readFileSync(bundlePath, "utf8"), context, { filename: bundlePath })

  assert.equal(typeof workerScope.onmessage, "function")
  assert.equal(context.document, undefined)
  await workerScope.onmessage({
    data: {
      requestId: "worker-production-proof",
      text: "# Worker\n\n**rendered**\n\n[unsafe](javascript:alert(1))\n\n<script>alert(1)</script>",
    },
  })

  assert.equal(messages.length, 1)
  assert.equal(messages[0].requestId, "worker-production-proof")
  assert.equal(messages[0].error, undefined)
  assert.match(messages[0].html, /<h1>Worker<\/h1>/)
  assert.match(messages[0].html, /<strong>rendered<\/strong>/)
  assert.doesNotMatch(messages[0].html, /javascript:|<script/i)
})
