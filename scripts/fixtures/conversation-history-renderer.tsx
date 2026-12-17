import React, { StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { flushSync } from "react-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter } from "react-router-dom"
import { useConversationHistory } from "@/features/chat/hooks/useConversationHistory"
import { MessageList } from "@/features/chat/components/MessageList"
import { useChatStore, chatBubbleToMessage } from "@/features/chat/model/chatStore"
import { useConversationUiStore } from "@/features/chat/model/conversationUiStore"
import { useTimelineUiStore } from "@/features/chat/model/timelineUiStore"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"
import "@/styles.css"

const sceneId = "history-renderer-scene"
const agentId = "history-renderer-agent"
const scopeId = `${sceneId}:${agentId}`
let root: Root | null = null
let client: QueryClient
let latest: ReturnType<typeof useConversationHistory> | null = null
let hidden = false
let ignoreAbort = false
let requests: RequestRecord[] = []
type RequestRecord = {cursor:number|null; signal:AbortSignal; resolve:(body:unknown,status?:number)=>void; reject:(reason:unknown)=>void; done:boolean}
Object.defineProperty(document, "hidden", {configurable:true, get:()=>hidden})
const delay = (ms=20) => new Promise((resolve)=>setTimeout(resolve,ms))
async function nextFrame() {
  await new Promise<void>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Renderer environment produced no animation frame within 5s")),5000)
    requestAnimationFrame(()=>{clearTimeout(timer);resolve()})
  })
}
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message) }
async function waitFor(test:()=>unknown, message:string, timeout=6000) {
  const start=performance.now()
  while (!test()) {
    if (performance.now()-start>timeout) throw new Error(`${message}; state=${JSON.stringify(latest?.view)} requests=${JSON.stringify(requests.map(r=>({cursor:r.cursor,done:r.done,aborted:r.signal.aborted})))}`)
    await delay(10)
  }
}
function bubble(order:number, metadata:Record<string,unknown>={}) {
  return {bubble_id:`history-${order}`, scene_id:sceneId, agent_instance_id:agentId, sort_order:order, role:"user",
    status:"completed", interaction_options:[], interaction_state:"none",
    text:`history-${order}`, text_format:"plain_text", channel:"web", created_at:"2026-10-17T00:00:00Z", updated_at:"2026-10-17T00:00:00Z", metadata}
}
function mockNetwork() {
  window.fetch = ((_input:RequestInfo|URL, options?:RequestInit) => new Promise<Response>((resolve,reject)=>{
    const url = new URL(String(_input), location.origin)
    const raw = url.searchParams.get("before_sort_order")
    const record:RequestRecord = {cursor:raw===null?null:Number(raw), signal:options?.signal as AbortSignal, done:false,
      resolve(body,status=200) { record.done=true; resolve(new Response(JSON.stringify(body), {status})) },
      reject(reason) { record.done=true; reject(reason) },
    }
    requests.push(record)
    const abort=()=>{if(!ignoreAbort) record.reject(record.signal.reason ?? new DOMException("cancel","AbortError"))}
    if(record.signal.aborted) abort(); else record.signal.addEventListener("abort",abort,{once:true})
  })) as typeof fetch
}
function Probe(props:{scene?:string}) {
  latest=useConversationHistory({sceneId:props.scene??sceneId,agentInstanceId:agentId})
  return null
}
function render(layout=false, width=1024, height=768, scene=sceneId) {
  root!.render(<StrictMode><QueryClientProvider client={client}>{layout
    ? <MemoryRouter><div style={{width,height}}><MessageList sceneId={scene} agentInstanceId={agentId} submitDisabled={false} onSubmitUserMessage={()=>{}} onRecallQueuedUserMessage={()=>{}} presentation={width<600?"mobile":"desktop"}/></div></MemoryRouter>
    : <Probe scene={scene}/>}</QueryClientProvider></StrictMode>)
}
async function setup(bubbles:any[]=[bubble(100)], options:{layout?:boolean;width?:number;height?:number;missingRuntime?:boolean;latestOrigin?:boolean;hydration?:string}={}) {
  root?.unmount(); client?.clear(); root=null; latest=null
  await delay()
  hidden=false; ignoreAbort=false; requests=[]
  useChatStore.getState().clearAllScenes(); useConversationUiStore.getState().clearAll(); useTimelineUiStore.getState().clearAll(); chatEventCoordinator.clearAll()
  const store=useChatStore.getState()
  store.openScene(sceneId,"History test")
  store.setRootAgentInstanceId(sceneId,agentId)
  store.setAgentInstance(sceneId,{instance_id:agentId,agent_definition_id:"test",status:"running"} as any)
  const generation=chatEventCoordinator.beginHydration(scopeId)
  chatEventCoordinator.dispatchBaselineHydration(sceneId,[{agentInstanceId:agentId,bubbles}],generation,agentId,"hot")
  if(options.latestOrigin) useConversationUiStore.getState().invalidateHistoryOrigin(scopeId,generation)
  if(options.missingRuntime || options.hydration) useChatStore.setState(state=>({scenes:{...state.scenes,[sceneId]:{...state.scenes[sceneId],agentRuntimeStates:options.missingRuntime?{}:{...state.scenes[sceneId].agentRuntimeStates,[scopeId]:{...state.scenes[sceneId].agentRuntimeStates[scopeId],hydrationState:options.hydration as any}}}}}))
  client=new QueryClient({defaultOptions:{queries:{refetchOnWindowFocus:false}}})
  mockNetwork()
  root=createRoot(document.getElementById("fixture")!)
  render(options.layout,options.width,options.height)
  await delay(100)
}
async function pendingRequest(index:number) {
  // StrictMode may start then cancel an initial request; only live requests count.
  await waitFor(()=>requests.filter(r=>!r.signal.aborted).length>index, `request ${index}`)
  return requests.filter(r=>!r.signal.aborted)[index]
}
const scope=()=>useConversationUiStore.getState().scopes[scopeId]
const tests:Array<[string,()=>Promise<void>]> = []
const test=(name:string,fn:()=>Promise<void>)=>tests.push([name,fn])

test("D1: StrictMode Hook drops stale available immediately and continues without a click",async()=>{
  await setup()
  ;(await pendingRequest(0)).resolve({messages:[bubble(90)]})
  await waitFor(()=>latest?.view.header==="load_more","confirmed header")
  useConversationUiStore.getState().appendMessages(scopeId,sceneId,agentId,[chatBubbleToMessage(bubble(90))])
  await waitFor(()=>latest?.view.header==="hidden","stale header hidden")
  const next=await pendingRequest(1); assert(next.cursor===90,"continues from consumed raw cursor"); next.resolve({messages:[]})
  await waitFor(()=>latest?.knowledge==="exhausted","exhausted")
  assert(scope().messages.length===2,"real-time candidate is not duplicated")
})

test("D2: same-tick selection change blocks old local reveal and late responses",async()=>{
  await setup(Array.from({length:150},(_,i)=>bubble(i+1)))
  const old=latest!; const count=scope().loadedHistoryCount
  ignoreAbort=true
  const request=await pendingRequest(0)
  useChatStore.getState().setActiveScene(null)
  old.revealPrevious(); old.retryHistory()
  assert(scope().loadedHistoryCount===count,"old local reveal rejected before rerender")
  useChatStore.getState().setActiveScene(sceneId)
  old.revealPrevious()
  assert(scope().loadedHistoryCount===count,"A-B-A in same tick does not revive old callback")
  request.resolve({messages:[bubble(0.5)]})
  await delay(100)
  assert(!scope().messages.some(m=>m.id==="history-0.5"),"late result not committed")
  const live=requests.find(r=>!r.signal.aborted&&!r.done); assert(live,"fresh selection can resume scanning")
  live.resolve({messages:[]})
  await waitFor(()=>latest?.knowledge==="exhausted","new query completed")
})

test("D6: local history and remote error coexist; retry double click issues one request",async()=>{
  await setup(Array.from({length:150},(_,i)=>bubble(i+1)))
  ;(await pendingRequest(0)).resolve({detail:"retry fixture"},400)
  await waitFor(()=>latest?.view.showProbeError,"error is visible alongside local history")
  assert(latest!.view.canReveal,"local history remains operable")
  const retry=latest!.retryHistory; const before=requests.length; retry(); retry()
  await waitFor(()=>requests.length===before+1,"single retry request")
  await waitFor(()=>latest?.retryPending,"retry disabled while fetching")
  requests.at(-1)!.resolve({messages:[]})
  await waitFor(()=>latest?.knowledge==="exhausted"&&!latest.retryPending,"retry success")
  assert(!latest!.view.showProbeError,"success clears error")
  const reveal=latest!.revealPrevious; reveal(); reveal()
  await delay(50)
  assert(scope().hiddenConversationMessageCount===20,"same-turn double reveal expands only 30")
})

test("D7: hiding document aborts in-flight request and resumes same cursor",async()=>{
  await setup()
  const first=await pendingRequest(0)
  hidden=true; document.dispatchEvent(new Event("visibilitychange"))
  assert(first.signal.aborted,"signal aborted synchronously")
  await delay(50); assert(!latest!.probeError,"cancel is not failure")
  hidden=false; document.dispatchEvent(new Event("visibilitychange"))
  const resumed=await pendingRequest(0)
  assert(resumed.cursor===first.cursor,"resume uses unconsumed cursor")
  resumed.resolve({messages:[bubble(90)]})
  await waitFor(()=>latest?.view.header==="load_more","resume available")
  hidden=true; document.dispatchEvent(new Event("visibilitychange")); await delay()
  hidden=false; document.dispatchEvent(new Event("visibilitychange")); await delay(50)
  assert(latest!.view.header==="load_more","already confirmed page survives visibility change")
})

test("A4: six timeline pages do not exhaust and seventh dialog page becomes available",async()=>{
  await setup([bubble(1000)])
  for(let i=0;i<6;i++){const r=await pendingRequest(i); assert(r.cursor===1000-i*100,"strict cursor"); r.resolve({messages:[{...bubble(900-i*100,{bubble_kind:"execution_process"}),role:"agent"}]})}
  ;(await pendingRequest(6)).resolve({messages:[bubble(300)]})
  await waitFor(()=>latest?.view.header==="load_more","seventh page available")
  assert(scope().messages.length===1,"precheck does not autoexpand nonempty history")
  await waitFor(()=>client.getQueryCache().getAll().length===1, `single candidate cache: ${JSON.stringify(client.getQueryCache().getAll().map(q=>({key:q.queryKey,observers:q.getObserversCount(),hasData:!!q.state.data})))}`)
})

test("A5: timeline-only baseline recovers the first conversation page without empty Header",async()=>{
  await setup([{...bubble(1000,{bubble_kind:"execution_process"}),role:"agent"}])
  assert(latest!.view.header==="hidden"&&latest!.view.emptyState==="checking","not a welcome empty state")
  ;(await pendingRequest(0)).resolve({messages:[bubble(900)]})
  await waitFor(()=>scope().visibleMessages.length===1,"first dialog recovered")
  ;(await pendingRequest(1)).resolve({messages:[]})
  await waitFor(()=>latest?.knowledge==="exhausted","empty raw page ends scan")
  assert(latest!.view.header==="hidden","no all-loaded header")
})

test("D3: source invalidation rejects old page and begins latest scan",async()=>{
  await setup(); ignoreAbort=true
  const old=await pendingRequest(0)
  chatEventCoordinator.resetSceneTransportGeneration(sceneId)
  await waitFor(()=>requests.some(r=>r.cursor===null&&!r.signal.aborted),"latest scan after reset")
  old.resolve({messages:[bubble(90)]}); await delay(50)
  assert(latest!.view.header==="hidden","stale candidate not displayed")
  requests.find(r=>r.cursor===null&&!r.signal.aborted)!.resolve({messages:[]})
  await waitFor(()=>latest?.knowledge==="exhausted","current source completes")
})

test("A7: clearing an active work set creates a new source and ignores its late failure",async()=>{
  await setup(); ignoreAbort=true
  const oldRequest=await pendingRequest(0)
  const oldRevision=scope().historyOrigin.revision
  useConversationUiStore.getState().clearScope(scopeId)
  await waitFor(()=>scope()?.historyOrigin.revision>oldRevision,"active scope re-created with fresh revision")
  const fresh=await pendingRequest(0)
  assert(fresh!==oldRequest&&fresh.cursor===null,"new source starts from latest")
  oldRequest.resolve({detail:"late failure"},400)
  await delay(30)
  assert(!latest!.probeError,"stale failure cannot overwrite new source")
  fresh.resolve({messages:[]})
  await waitFor(()=>latest?.view.emptyState==="ready_empty","new authoritative empty result completes")
  assert(latest!.view.header==="hidden","cleared empty scope has no header")
})

test("D2: reuse mounted Hook while switching Scene does not strand its source token",async()=>{
  await setup()
  const other="history-renderer-other"
  const store=useChatStore.getState(); store.openScene(other,"other"); store.setRootAgentInstanceId(other,agentId); store.setAgentInstance(other,{instance_id:agentId,agent_definition_id:"test",status:"running"} as any)
  const gen=chatEventCoordinator.beginHydration(`${other}:${agentId}`)
  chatEventCoordinator.dispatchBaselineHydration(other,[{agentInstanceId:agentId,bubbles:[{...bubble(200),scene_id:other}]}],gen,agentId)
  render(false,1024,768,other)
  await waitFor(()=>requests.some(r=>r.cursor===200&&!r.signal.aborted),"new scene starts at its own cursor")
  requests.find(r=>r.cursor===200&&!r.signal.aborted)!.resolve({messages:[]})
  await waitFor(()=>latest?.knowledge==="exhausted","reused Hook completes new scene")
})

const dimensions:Array<Record<string,unknown>>=[]
test("A2 DOM: desktop/mobile empty state has no Header or overflow; missing/failed runtime is not welcome",async()=>{
  for(const [width,height] of [[1024,768],[390,844]]) {
    await setup([],{layout:true,width,height})
    await waitFor(()=>document.querySelector('[data-testid="virtuoso-scroller"]'),"scroller mounted")
    await delay(150)
    const scroller=document.querySelector('[data-testid="virtuoso-scroller"]') as HTMLElement
    assert(scroller.textContent?.includes("Send your first message"),"true empty welcome")
    assert(!scroller.textContent?.includes("历史消息"),"no historical header")
    const overflow=scroller.scrollHeight-scroller.clientHeight
    dimensions.push({width,height,clientHeight:scroller.clientHeight,scrollHeight:scroller.scrollHeight,overflow})
    assert(scroller.clientHeight>0&&overflow<=1,"empty viewport must not overflow")
  }
  await setup([],{layout:true,missingRuntime:true}); await delay(100)
  assert(!document.body.textContent?.includes("Send your first message"),"missing runtime is not ready")
  await setup([],{layout:true,hydration:"failed"}); await delay(100)
  assert(document.body.textContent?.includes("历史记录恢复失败"),"baseline failure remains visible")
})

function firstVisible(scroller:HTMLElement) {
  const rect=scroller.getBoundingClientRect()
  return [...scroller.querySelectorAll('[data-testid="virtuoso-item-list"] > [data-index]')].find(el=>{const r=el.getBoundingClientRect();return r.bottom>rect.top&&r.top<rect.bottom}) as HTMLElement|undefined
}
async function scrollAndSettle(scroller:HTMLElement, top:number) {
  await waitFor(()=>scroller.scrollHeight>top+scroller.clientHeight,"list has measured scroll extent")
  scroller.dispatchEvent(new WheelEvent("wheel",{deltaY:-100,bubbles:true}))
  scroller.scrollTop=top
  await waitFor(()=>firstVisible(scroller),"visible message after scroll")
  let stable=0, previous=""
  for(let i=0;i<60&&stable<2;i++) {
    await nextFrame()
    const el=firstVisible(scroller)
    const key=el?`${el.getAttribute("data-message-identity")}:${el.getBoundingClientRect().top}:${scroller.scrollTop}`:""
    stable=key&&key===previous?stable+1:0; previous=key
  }
  assert(stable===2,"visible identity/offset stabilized")
}

async function settleReveal() {
  for(let i=0;i<6;i++) await nextFrame()
  await delay(50)
}

test("D5 DOM: local expansion preserves visible identity/offset with nonzero firstItemIndex",async()=>{
  await setup(Array.from({length:150},(_,i)=>bubble(i+1)),{layout:true})
  ;(await pendingRequest(0)).resolve({messages:[]})
  const scroller=document.querySelector('[data-testid="virtuoso-scroller"]') as HTMLElement
  await waitFor(()=>scroller.querySelector('[data-index]'),"items measured")
  await scrollAndSettle(scroller,1000)
  const before=firstVisible(scroller)!; assert(before,"visible anchor")
  const identity=before.getAttribute("data-message-identity"); const offset=before.getBoundingClientRect().top-scroller.getBoundingClientRect().top
  const button=[...scroller.querySelectorAll("button")].find(el=>el.textContent?.includes("向上滚动"))!
  assert(button,"local reveal button"); button.click(); await settleReveal()
  assert(scope().hiddenConversationMessageCount===20,"local expansion committed")
  const after=[...scroller.querySelectorAll('[data-message-identity]')].find(el=>el.getAttribute("data-message-identity")===identity)
  assert(after,"same message remains rendered")
  const delta=after.getBoundingClientRect().top-scroller.getBoundingClientRect().top-offset
  dimensions.push({case:"local-expand-anchor",delta})
  assert(Math.abs(delta)<=2,`local expansion anchor drift ${delta}`)
})

test("D5 DOM: middle insertion is corrected even when firstItemIndex does not change",async()=>{
  const bubbles=[bubble(10),...Array.from({length:39},(_,i)=>bubble(i+30))]
  await setup(bubbles,{layout:true,latestOrigin:true})
  ;(await pendingRequest(0)).resolve({messages:[bubble(20)]})
  const scroller=document.querySelector('[data-testid="virtuoso-scroller"]') as HTMLElement
  await waitFor(()=>[...scroller.querySelectorAll("button")].some(el=>el.textContent?.includes("向上滚动")),"remote reveal")
  await scrollAndSettle(scroller,1000)
  const before=firstVisible(scroller)!; const identity=before.getAttribute("data-message-identity"); const offset=before.getBoundingClientRect().top-scroller.getBoundingClientRect().top
  ;[...scroller.querySelectorAll("button")].find(el=>el.textContent?.includes("向上滚动"))!.click()
  await settleReveal()
  assert(scope().messages.some(m=>m.id==="history-20"),"middle candidate was inserted")
  const after=[...scroller.querySelectorAll('[data-message-identity]')].find(el=>el.getAttribute("data-message-identity")===identity)
  assert(after,"middle insertion anchor retained")
  const delta=after.getBoundingClientRect().top-scroller.getBoundingClientRect().top-offset
  dimensions.push({case:"middle-insert-anchor",delta})
  assert(Math.abs(delta)<=2,`middle insertion anchor drift ${delta}`)
})

test("D5 DOM: prepend into a short scrollable list preserves the same visible message",async()=>{
  await setup(Array.from({length:7},(_,i)=>bubble(50+i)),{layout:true,height:480})
  ;(await pendingRequest(0)).resolve({messages:[bubble(47),bubble(48),bubble(49)]})
  const scroller=document.querySelector('[data-testid="virtuoso-scroller"]') as HTMLElement
  await waitFor(()=>[...scroller.querySelectorAll("button")].some(el=>el.textContent?.includes("向上滚动")),"short-list reveal")
  await scrollAndSettle(scroller,100)
  const anchor=firstVisible(scroller)!
  const identity=anchor.getAttribute("data-message-identity")
  const offset=anchor.getBoundingClientRect().top-scroller.getBoundingClientRect().top
  ;[...scroller.querySelectorAll("button")].find(el=>el.textContent?.includes("向上滚动"))!.click()
  await settleReveal()
  const after=[...scroller.querySelectorAll('[data-message-identity]')].find(el=>el.getAttribute("data-message-identity")===identity)
  assert(after,"short-list anchor still rendered")
  const delta=after.getBoundingClientRect().top-scroller.getBoundingClientRect().top-offset
  dimensions.push({case:"short-prepend-anchor",delta})
  assert(Math.abs(delta)<=2,`short-list prepend drift ${delta}`)
})

test("D5 DOM: new user scroll or same-scope hydration invalidates a pending anchor transaction",async()=>{
  for(const cause of ["none","wheel","hydration"]) {
    await setup([bubble(10),...Array.from({length:49},(_,i)=>bubble(i+30))],{layout:true,latestOrigin:true})
    ;(await pendingRequest(0)).resolve({messages:[bubble(20)]})
    const scroller=document.querySelector('[data-testid="virtuoso-scroller"]') as HTMLElement
    await waitFor(()=>[...scroller.querySelectorAll("button")].some(el=>el.textContent?.includes("向上滚动")),"reveal before cancel")
    await scrollAndSettle(scroller,1500)
    const button=[...scroller.querySelectorAll("button")].find(el=>el.textContent?.includes("向上滚动"))!
    const scrollTopProperty=Object.getOwnPropertyDescriptor(Element.prototype,"scrollTop")!
    const anchorWrites:string[]=[]
    Object.defineProperty(scroller,"scrollTop",{configurable:true,
      get(){return scrollTopProperty.get!.call(scroller)},
      set(value){
        const stack=new Error().stack??""
        if(stack.includes("attemptAdjustment")) anchorWrites.push(stack)
        scrollTopProperty.set!.call(scroller,value)
      },
    })
    flushSync(()=>button.click())
    if(cause==="wheel") scroller.dispatchEvent(new WheelEvent("wheel",{deltaY:120,bubbles:true}))
    else if(cause==="hydration") chatEventCoordinator.beginHydration(scopeId)
    scroller.scrollTop=2000
    await settleReveal()
    if(cause==="none") assert(anchorWrites.length>0,"control: instrumentation observes active anchor adjustment")
    else assert(anchorWrites.length===0, `${cause} must prevent writes from the old anchor transaction`)
  }
})

test("A2 DOM: genuinely oversized empty-state content remains scrollable",async()=>{
  await setup([],{layout:true,width:190,height:80})
  const scroller=document.querySelector('[data-testid="virtuoso-scroller"]') as HTMLElement
  await settleReveal()
  assert(scroller.scrollHeight>scroller.clientHeight,"real content overflow is retained")
  assert(getComputedStyle(scroller).overflowY==="auto","normal scrolling remains enabled")
})

test("Agent replies: media diagnostics stay out of restored and incoming message headers", async () => {
  const reply = (order: number, reason?: string) => ({
    ...bubble(order, reason ? { media_degradation_notices: [{
      resource_id: `r${order}`, kind: "image", target_protocol: "openai_responses", reason_code: reason, inline_bytes: 100,
    }] } : {}),
    role: "agent",
  })
  for (const width of [960, 390]) {
    await setup([reply(1), reply(2, "oss_url_missing")], { layout: true, width, height: 800 })
    chatEventCoordinator.dispatchIncrementalBubbles(sceneId, [{
      agentInstanceId: agentId, bubbles: [reply(3, "user_switch_off"), reply(4, "url_unavailable")],
    }], agentId)
    const rows = () => [...document.querySelectorAll<HTMLElement>("[data-message-identity]")]
    await waitFor(() => rows().length === 4, `restored and incoming replies at ${width}`)
    const time = new Date(bubble(1).created_at).toLocaleTimeString()
    for (const [index, row] of rows().entries()) {
      assert(row.querySelector("article")?.textContent === `history-${index + 1}`, "reply body preserved")
      const header = row.querySelector(".chat-reply-meta")
      assert(header && header.textContent === `Agent${time}`, `unexpected header at ${width}: ${header?.textContent}`)
      assert(header.querySelector('button[aria-label="复制消息内容"]'), "copy preserved")
      assert(!header.querySelector('[title*="Base64"], [title*="OSS"]'), "no transport tooltip")
    }
  }
})

test("Agent document: equivalent HTML and Markdown read alike across roles", async () => {
  const md = "导语\n\n## 结果\n\n[来源](https://example.org) 与 **结论**\n\n下一段\n\n> 说明\n\n|方式|数值|\n|:---|---:|\n|甲|45.5%|"
  const html = '<article><p>导语</p><h2>结果</h2><p><a href="https://example.org">来源</a> 与 <strong>结论</strong></p><p>下一段</p><blockquote><p>说明</p></blockquote><table><thead><tr><th align="left">方式</th><th align="right">数值</th></tr></thead><tbody><tr><td align="left">甲</td><td align="right">45.5%</td></tr></tbody></table></article>'
  let reference = ""
  for (const role of ["agent", "local_agent", "remote_agent"]) {
    for (const format of ["html", "markdown"]) {
      const reply = { ...bubble(2), role, text_format: format, text: format === "html" ? html : md }
      await setup([bubble(1), reply], {layout:true, width:960, height:850})
      await waitFor(() => document.querySelector(".chat-agent-reply td"), `${role} ${format} rendered`)
      const doc = document.querySelector<HTMLElement>(".chat-agent-reply .html-document")!
      const style = (selector:string) => getComputedStyle(doc.querySelector(selector)!)
      const layout = [getComputedStyle(doc).fontSize, style("p").lineHeight, style("h2").fontSize,
        style("h2").lineHeight, style("h2").marginTop, style("h2 + p").marginTop, style("p + p").marginTop,
        style("a").textDecorationLine, style("blockquote").backgroundColor, style("td:last-child").textAlign].join("/")
      assert(layout.startsWith("16px/28px/20px/30px/30px/8px/12px/underline/"), layout)
      assert(!reference || reference === layout, `${role} ${format}: ${layout} vs ${reference}`)
      reference = layout
      assert(style("td:last-child").textAlign === "right", "respect column alignment")
      checkCompactTable(doc)
      assert(document.querySelectorAll(".chat-agent-reply").length === 1, "user message not restyled")
      assert(doc.closest("[data-message-identity]")!.querySelector('button[aria-label="复制消息内容"]'), "copy still available")
    }
  }
})

test("Agent document: unmarked columns and wrapped lines start at the left edge", async () => {
  const record = "已收到请求，正在核对各项记录。核对完成后，表格中的时间和说明会一起更新。"
  const documents = {
    html: `<table><thead><tr><th>本机时间</th><th>查到的记录</th></tr></thead><tbody>
      <tr><td>06:53:42</td><td>消息已接收。</td></tr><tr><td>06:54:04</td><td>${record}</td></tr></tbody></table>`,
    markdown: `|本机时间|查到的记录|\n|---|---|\n|06:53:42|消息已接收。|\n|06:54:04|${record}|`,
  }
  for (const [text_format, text] of Object.entries(documents)) {
    for (const width of [960, 390]) {
      await setup([{ ...bubble(1), role: "agent", text_format, text }], { layout: true, width, height: 600 })
      await waitFor(() => document.querySelector(".chat-agent-reply tbody td"), `${text_format} table rendered`)
      await settleReveal()
      const table = document.querySelector<HTMLTableElement>(".chat-agent-reply table")!
      const cells = table.querySelectorAll("tbody td")
      assert(cells.length === 4 && cells[3].textContent === record, "both records preserved")
      for (const th of table.querySelectorAll("th")) assert(getComputedStyle(th).textAlign === "center", "centered header")
      for (const td of cells) assert(getComputedStyle(td).textAlign === "left", `${text_format} default column alignment at ${width}`)
      const range = document.createRange()
      range.selectNodeContents(cells[1])
      const start = range.getBoundingClientRect().left
      range.selectNodeContents(cells[3])
      const lines = [...range.getClientRects()]
      if (width === 390) assert(lines.length > 1, "long record wraps on narrow panels")
      assert(lines.every(line => Math.abs(line.left - start) < 1), "each wrapped line starts below the short record")
    }
  }
})

function checkCompactTable(doc: HTMLElement) {
  const table = doc.querySelector("table")!
  const bounds = doc.getBoundingClientRect(), box = table.getBoundingClientRect()
  const frame = getComputedStyle(table)
  assert(box.width < bounds.width - 1, "short table keeps its natural width")
  assert(Math.abs((box.left - bounds.left) - (bounds.right - box.right)) < 1, "table centered in document")
  assert(parseFloat(frame.borderTopLeftRadius) > 0 && parseFloat(frame.borderLeftWidth) > 0, "rounded frame")
  const headers = table.querySelectorAll("th")
  assert(headers.length === 2, "both column titles rendered")
  for (const th of headers) {
    const style = getComputedStyle(th)
    assert(style.textAlign === "center" && style.backgroundColor !== "rgba(0, 0, 0, 0)", "center each shaded header independently")
  }
  assert(getComputedStyle(table.querySelector("td:last-child")!).textAlign === "right", "data alignment remains independent")
}

test("Agent document: mixed tool, message and collaboration rows share one reading column", async () => {
  const prompt = "清晨的山谷，保留原有光影。\n保留原文 **加粗标记** 和 <标签>。"
  const table = '<table><thead><tr><th align="left">项目</th><th align="right">价格</th></tr></thead><tbody><tr><td>文字搜索</td><td align="right">5 元</td></tr><tr><td>网页读取</td><td align="right">3 元</td></tr></tbody></table>'
  const html = `<article><section><h2>用量示例</h2><div class="web-doc-markdown"><p>按调用次数计量，详见<a href="https://example.org/">计费说明</a>。</p>${table}</div></section></article>`
  const web = (order: number, tool: string, legacy = false) => ({
    ...bubble(order, { bubble_kind: legacy ? "tool_call" : "user_visible_tool_result", result_kind: "web_document",
      tool_name: tool, tool_call_id: `web-${order}`, ui_preview: { ui_kind: "web_tools", html_content: html } }),
    role: "agent", text: tool,
  })
  const image = { ...bubble(4, { bubble_kind: "user_visible_tool_result", result_kind: "image_generation",
    tool_name: "generate_image", image_request: { prompt } }), role: "agent", text: "图片生成结果" }
  const local = { ...bubble(5, { local_agent: { name: "排版检查" } }), role: "local_agent", text: "已核对第一组示例。" }
  const remote = { ...bubble(6, { remote_agent: { name: "数据复核" } }), role: "remote_agent", text_format: "markdown", text: "已核对 **第二组示例**。" }
  const reply = { ...bubble(7), role: "agent", text_format: "html", text: "<p>两组示例使用相同的计量单位。</p>" }
  for (const width of [960, 390]) {
    const user = { ...bubble(1), text: "请比较两种计费方式。" }
    await setup([user, web(2, "web_search"), web(3, "read_url_context"), image, local, remote, reply], { layout: true, width, height: 1650 })
    await waitFor(() => document.querySelectorAll("[data-message-identity] table").length === 2 && document.querySelector(".html-document strong"), "mixed documents rendered")
    await settleReveal()
    const scroller = document.querySelector<HTMLElement>('[data-testid="virtuoso-scroller"]')!
    const [userRow, ...others] = scroller.querySelectorAll<HTMLElement>("[data-message-identity]")
    assert(!userRow.matches(".chat-agent-reply") && !userRow.querySelector(".chat-agent-reply"), "user is not a reply")
    assert(getComputedStyle(userRow.querySelector("article")!).color === "rgb(255, 255, 255)", "user keeps inverted foreground")
    assert(others.length === 6, `expected six non-user messages at ${width}`)
    const reference = others[5].querySelector("p")!
    const typography = (el: Element) => {
      const style = getComputedStyle(el)
      return [style.fontFamily, style.fontSize, style.lineHeight, style.color].join("/")
    }
    for (const row of others) {
      const body = row.querySelector<HTMLElement>(".chat-reply-plain, .html-document p, article > pre")!
      const meta = row.querySelector<HTMLElement>(".chat-reply-meta")!
      const rect = row.getBoundingClientRect()
      const gutter = Math.max(16, Math.min(80, rect.width * 0.05))
      assert(body && meta && meta.querySelector("button"), `body, metadata and copy at ${width}: ${row.textContent?.slice(0, 50)}`)
      assert(typography(body) === typography(reference), `different body typography: ${typography(body)}`)
      for (const part of [body, meta]) {
        assert(Math.abs(part.getBoundingClientRect().left - rect.left - gutter) < 1, `unexpected inset at ${width}`)
      }
      assert(row.scrollWidth <= row.clientWidth + 1, `no row overflow at ${width}`)
    }
    assert(others[2].querySelector(".chat-reply-plain")?.textContent === prompt, "image prompt remains literal text")
    assert(scroller.scrollWidth <= scroller.clientWidth + 1, "no message list overflow")
    for (const row of others.slice(0, 2)) checkCompactTable(row.querySelector<HTMLElement>(".html-document")!)
    // The same component must also handle rows appended after initial hydration.
    useConversationUiStore.getState().appendMessages(scopeId, sceneId, agentId, [chatBubbleToMessage(web(8, "read_url_context", true))])
    await waitFor(() => scroller.querySelectorAll("table").length === 3, "legacy tool result appended")
    const legacy = scroller.querySelector<HTMLElement>('[data-message-identity]:last-child .html-document')!
    assert(typography(legacy.querySelector("p")!) === typography(reference), "legacy tool shares the document style")
    checkCompactTable(legacy)
  }
})

test("Agent document: panel-relative gutters and nested content without page overflow", async () => {
  const long = "path_segment".repeat(35)
  const text = `<h1>目录</h1><section><h2>说明</h2><dl><dt>概念</dt><dd>一段解释</dd></dl>
    <details><summary>展开示例</summary><ol><li>引用<blockquote><p>说明</p><ul><li><kbd>Tab</kbd> 与 <code>${long}</code></li></ul></blockquote></li></ol>
    <pre><code>${long}</code></pre><figure><img width="12" alt="示例" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="><figcaption>图注</figcaption></figure>
    <table><caption>比较</caption><tbody><tr>${"<td>数值</td>".repeat(8)}<td><a href="https://example.org">${long}</a></td></tr></tbody></table>
    <p>公式 H<sub>2</sub>O，出处<sup><a href="#note">1</a></sup></p></details></section>`
  for (const width of [300, 390, 960, 1568, 1920]) {
    await setup([{ ...bubble(3), role:"agent", text_format:"html", text }], {layout:true, width, height:750})
    const doc = document.querySelector<HTMLElement>(".chat-agent-reply .html-document")!
    const row = doc.closest<HTMLElement>("[data-message-identity]")!
    const summary = doc.querySelector("summary")!
    summary.click()
    await nextFrame()
    assert(summary.parentElement!.hasAttribute("open"), "expand details")
    const box = doc.getBoundingClientRect(), bounds = row.getBoundingClientRect()
    const gap = Math.max(16, Math.min(bounds.width * 0.05, 80))
    assert(Math.abs(box.left - bounds.left - gap) < 1 && Math.abs(bounds.right - box.right - gap) < 1, `double inset at ${width}`)
    assert(doc.scrollWidth <= doc.clientWidth + 1 && row.scrollWidth <= row.clientWidth + 1, `horizontal leak at ${width}`)
    assert(doc.querySelector("img")!.clientWidth === 12, "avoid enlarging small images")
    assert(getComputedStyle(doc.querySelector("h1")!).marginTop === "0px", "no blank lead")
    assert(getComputedStyle(doc.querySelector("pre")!).overflowX === "auto", "long code scrolls locally")
    if (width < 600) {
      const table = doc.querySelector("table")!
      assert(table.scrollWidth > table.clientWidth && getComputedStyle(table).overflowX === "auto", "wide table scrolls locally")
    }
    summary.click()
    assert(!summary.parentElement!.hasAttribute("open"), "collapse details")
  }
})

async function run() {
  const results=[]
  for(const [name,fn] of tests){
    console.log(`HISTORY_TEST_START ${name}`)
    try {await fn();results.push({name,passed:true});console.log(`HISTORY_TEST_PASS ${name}`)}
    catch(error){results.push({name,passed:false,error:error instanceof Error?error.stack:String(error)});console.error(`HISTORY_TEST_FAIL ${name}`,error)}
  }
  root?.unmount(); client?.clear()
  ;(window as any).__historyTestResults={passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,results,dimensions}
}
void run().catch(error=>{(window as any).__historyTestResults={failed:1,error:String(error)}})
