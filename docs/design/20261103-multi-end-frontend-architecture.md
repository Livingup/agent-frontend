# 20261103-multi-end-frontend-architecture

## 0. 元信息

- 仓库：agent-frontend master @ dc1c203f4f068e9b4c408167555f474796d9f06a。
- 文档日期：20261103。
- 文档性质：Electron 壳、PC 浏览器、移动浏览器的多端前端目标架构与修改计划。
- 实施状态：**阶段 0-6 及用户验收反馈修复已完成，包括移动导航、纯规则、共享用例 Hooks/controller、Desktop/Mobile View、Shell Header、主题 token、移动执行问题列表和目录树触摸交互；真实浏览器、手机和 Electron 端到端验收由用户负责。**
- 设计阶段：前端代码架构 + 前端技术架构 + 导航与布局设计。
- UI 视觉设计：沿用当前品牌、主题和组件视觉，不新增页面级视觉稿或切图，不做视觉推翻重做。
- 参考规范：`frontend-architecture-standard`、`frontend-tech-architecture-standard`；按项目现有 `features/<域>/{api,hooks,model,runtime,components}` 结构适配，不机械迁移为 Skill 示例目录。
- 现状依据：既有工程规约召回、主 Agent 直接源码阅读，以及 MDN Responsive Design、MDN Container Queries、Material Canonical Layouts 的公开设计原则。
- 验证边界：typecheck、production build、导航 5 项、纯规则 8 项、布局 3 项、视图组合/主题 4 项及主要 Chat 回归已通过；`git diff --check` 通过。仍有两项未通过：UI 隔离的 TimelineStore 300 次更新小于 250ms 计时断言（既有波动，最终独立复跑约 615ms），以及执行交互回归的 pendingInteraction 断言（实际 undefined、预期 interaction-1；相关 executionProcess/ExecutionMonitorPanel/agentUiProjection/chatStore 未在本次修改，且该扩展测试未纳入阶段 0 基线）。按用户要求，Agent 不继续浏览器或设备端到端测试，验收由用户负责。

### 用户需求原文

1. “这样吧，你先进行前端设计。然后根据设计方案给出修改计划”
2. “你有前端架构设计skill吧，可以参考下，综合判断下”
3. “对了我希望移动端先不展示这结果系统配置菜单。移动端主要就是来对话这几个设置功能的菜单先不给移动端展示”
4. “然后创建你的前端支持多端的设计方案（el壳，pc浏览器，移动端浏览器）文档。”

### 需求解释

- “el壳”按项目现有 `electron-desktop` 理解。
- “移动端主要就是来对话”落实为：Mobile Web 只保留 Chat 相关一级导航，不展示系统配置与诊断入口。
- “不展示菜单”是导航入口隐藏，不是权限控制，不新增路由封禁或自动重定向。

## 1. 设计目标与范围

### 1.1 目标

1. 三端共享同一套 React 业务 Renderer、Runtime/session、路由语义、API、DTO、query key、store、事件 reducer 与 Chat 状态机。
2. Electron 与 PC 浏览器使用桌面工作站形态；移动浏览器使用单列、触摸优先的对话工作面。
3. 将复杂页面的共享业务控制、纯业务规则、桌面视图和移动视图分离，降低大组件与双端分支的维护风险。
4. 移动端只呈现对话相关导航，系统配置和诊断菜单暂不展示。
5. 重构不改变 Scene attach/recovery、presence、消息发送、任务中断/停止、工作区、终端与持久化行为。

### 1.2 范围内

- `electron-desktop`、`desktop-web`、`mobile-web` 的 Shell、导航、布局、交互和展示适配。
- AppShell 与 ChatPage 的目标组件边界。
- 共享 model、hooks、stores、runtime 与 view 的职责划分。
- 移动导航精简、双视图拆分、测试和工程记忆同步计划。

### 1.3 范围外

- 不修改后端 API、数据库、Runtime 事件协议或认证协议。
- 不新增一套 `mobile/*` 业务 API、store、reducer 或路由。
- 不把菜单隐藏扩展为权限系统改造。
- 不全量迁移现有 DTO、Chat store、Scene recovery 或终端架构。
- 不默认引入新状态库、Worker、container query 或新的重型测试框架。
- 不重做现有视觉品牌，不生成新切图。

## 2. 当前实现事实与问题判断

### 2.1 已经正确的核心方向

1. `src/shared/api/runtimeAccess.ts` 定义 `electron-desktop | desktop-web | mobile-web`，并集中识别运行端。
2. `src/shared/hooks/useRuntimeLayoutMode.ts` 将运行端类型转换为 `desktop | mobile` 布局模式，并处理窄屏、粗指针、resize 与 orientationchange。
3. PC 与移动共用同一 React 业务实现，没有独立的移动业务目录。
4. `src/shared/layout/AppShell.tsx` 已按端切换顶部导航、Scene Tabs、分栏开关和 Git footer；阶段 1 起移动端不再渲染配置主菜单。
5. `src/features/chat/components/ChatPage.tsx` 已实现桌面多栏与移动单面板切换，不是单纯缩放桌面页面。
6. `ConversationPane`、`TimelinePane`、`Composer`、`WorkspaceTree`、`TerminalPanelContainer` 等业务组件由两端复用。

### 2.2 当前需要改造的实现问题

1. 阶段 4 已将 ChatPage 的两套大渲染分支移出；父层继续负责 Scene attach/recovery、持久化、页面级 fallback、Scene Tabs portal 与唯一 controller 创建。
2. `DesktopChatView` 与 `MobileChatView` 已分别承载桌面多栏和移动单面板；`ChatAgentHeader`、`ChatWorkspacePanel`、`ChatAgentComposer` 消除两端重复接线，`chat-view-composition` 测试防止 View 重新引入请求或 Scene 副作用。
3. 阶段 2/3 已将纯规则、配置查询、Workspace、桌面布局和消息/Agent/任务操作用例移入 model 与专用 Hooks，并由 `useChatPageController` 组合；ChatPage 仍保留 Scene attach/recovery、持久化编排和两套 JSX，后续只拆视图，不重复创建业务副作用。
4. 阶段 5 已将 AppShell 从约 497 行降至 236 行；Desktop/Mobile Header、共享 ShellHeaderActions 与 ShellAccountMenu 已落地，AppShell 保留路由、Git footer、Electron drag 和 Chat 常驻。
5. 阶段 1 已抽离导航策略并移除移动配置主菜单、`log`、`Settings` 与配置二级导航；后续 Shell 拆分必须保持该移动端约束，不得回退。
6. 本次新增/拆分的 Desktop/Mobile View 与 Agent Header 已清理固定 hex、`slate-*`、`blue-*`、`amber-*` 和 `bg-white`，并纳入视图组合静态门禁；Composer、MessageList 等历史组件的全量 token 迁移不在本次范围。
7. 本次文件名检索未发现以 mobile/responsive/multi-end 命名的专门测试；这不能证明所有脚本都没有相关断言，但不能把当前实现视为已经完成多端兼容性验收。

### 2.3 综合结论

顶层的“共享业务 Renderer + 端差异 Shell/布局/交互适配”方向正确，应保留。改造重点不是推翻多端方案，而是收敛复杂页面内部职责，并按新要求收缩移动导航。

## 3. 架构决策

### D1：三端共享业务核心，端差异只位于适配层

- API、DTO、TanStack Query key、Zustand store、事件 reducer、Scene Presence、RuntimeAuthGate、Chat 持久化与资源 CRUD 不得按端复制。
- Shell、导航 chrome、布局密度、输入方式、详情展开方式和 presentation view 可以按端分叉。
- 禁止在业务服务、API client、持久化队列和 scene reducer 中散落 `isMobile` 判断。

### D2：运行端类型与布局模式继续分离

- `RuntimeClientKind` 回答“当前运行在什么容器/交付端”。
- `RuntimeLayoutMode` 回答“当前应采用桌面还是移动布局”。
- Electron 保持桌面布局；普通浏览器结合窄屏和输入能力进入移动布局。
- 第一阶段不改变现有断点算法；只有真实设备证据证明需要时才调整。

### D3：大布局差异使用 View Adapter，小差异使用响应式 CSS

- 列数、间距、卡片网格、表单排列等小差异使用 Flex/Grid、现有 Tailwind 断点和共享 primitives。
- PC 多栏与移动单列、导航结构、面板并列与互斥等大差异使用 `DesktopXxxView` / `MobileXxxView` 或等价适配组件。
- 两个 View 必须共享同一组业务规则、数据与操作，不得复制业务用例。

### D4：共享控制器只能有一个实例

- ChatPage 在父层创建共享 controller，再根据布局选择 DesktopChatView 或 MobileChatView。
- 不得在两个 View 内分别创建 Scene runtime、attach、heartbeat、消息订阅或持久化控制器。
- 布局切换只能替换视图，不得重新执行业务副作用。

### D5：规则、操作用例与视图各归其位

- 不依赖框架的业务规则放在现有 `features/chat/model/`，并尽可能用确定性测试覆盖。
- 查询、状态和操作由现有 `features/chat/hooks/` 组织。
- 发送、撤回、中断、完成任务、切换策略等操作分别由对应操作 Hook 负责。
- `useChatPageController` 只组合专用 Hook，不成为另一个集中全部逻辑的大文件。
- View 可以保留局部 UI 状态、事件转交和渲染分支，但不得直接发请求或复制业务规则。

### D6：高频状态保持最小订阅范围

- 不新建 monolithic Context 或全局状态总线。
- 不把流式消息、终端输出、工具事件提升到页面根 controller。
- 继续沿用 `conversationUiStore`、`timelineUiStore`、xterm presentation buffer 与现有细粒度 selector。
- `ConversationPane` 与 `TimelinePane` 继续只接收基础标识和稳定回调，保留父层重绘时子树 bailout 的能力。

### D7：Mobile Web 当前只开放对话导航

- 移动端不展示 Agent、MCP、Skill、Memory、LLM、Compression、LACP、Tools、Settings、log 及其配置二级导航。
- 移动端保留 Chat、Scene Tabs、新对话、账号信息与退出登录。
- 当只剩 Chat 一个一级入口时，不显示移动主菜单下拉按钮。
- 该需求通过导航配置和渲染分支实现，不仅用 CSS 视觉隐藏。
- 不改变路由权限，不强制重定向直接 URL。

### D8：改造不大范围扩散

- 不重命名 `features/chat` 为其他范式目录。
- 不在本次顺手迁移所有 DTO、store 或 Runtime 模块。
- 不为符合通用示例而新建无实际职责的层级。

## 4. 三端产品与交付设计

| 维度 | electron-desktop | desktop-web | mobile-web |
|---|---|---|---|
| 产品形态 | 完整桌面工作站 | PC 浏览器工作站 | 单列对话工作面 |
| 一级导航 | 全部现有桌面入口 | 全部现有桌面入口 | 只保留 Chat 相关入口 |
| Chat 布局 | 多栏、拖拽、并列监控 | 多栏、响应式降级 | 单列、互斥辅助面板 |
| 输入方式 | 键盘、鼠标、拖拽、多窗口 | 键盘、鼠标、浏览器多标签 | 触摸、横滑、软键盘 |
| Shell 能力 | 窗口拖拽、托盘、多窗口、preload 桥 | 普通浏览器能力，无 Electron 前提 | 移动视口、安全区、后台恢复 |
| 前端交付 | packaged `app://renderer` | HTTP-served SPA | HTTP-served SPA |
| Runtime 访问 | 相对 `/api/*` 经 Electron broker | release 默认同源 `window.location.origin` | release 默认同源 `window.location.origin` |
| 专属限制 | 不直接依赖 Node/Electron 主进程对象 | 不使用 preload 作为业务前提 | 不显示桌面配置导航与桌面分栏 chrome |

### 4.1 共享启动链路

```text
src/main.tsx
  -> src/app/router.tsx
  -> RuntimeAuthGate
  -> AppShell
  -> Feature routes
  -> Shared Runtime/API/state modules
```

- 启动链路、Runtime/session、认证/bootstrap 与错误恢复语义不变。
- `/pdf-viewer` 继续保持独立页面能力。
- Vite dev proxy 只用于开发，不作为 release 浏览器或手机连接策略。

## 5. 目标组件与代码结构

### 5.1 目标组合关系

```text
AppShell
├─ DesktopShellHeader（已实施）
│  ├─ 桌面一级导航
│  ├─ 桌面 Scene Tabs
│  ├─ 工作区/终端分栏开关
│  └─ 桌面账号入口
├─ MobileShellHeader（已实施）
│  ├─ 移动 Scene Tabs / 新对话
│  └─ 移动账号入口
└─ Feature routes
   └─ ChatPage
      ├─ useChatPageController（唯一实例，仅组合）
      │  ├─ Scene runtime / recovery / presence
      │  ├─ Workspace / project / directory
      │  ├─ 查询与操作 Hooks
      │  └─ 共享 UI 状态与派生 view model
      ├─ DesktopChatView
      └─ MobileChatView
```

### 5.2 ChatPage

目标职责仅包括：

1. 创建共享 controller。
2. 读取统一布局模式。
3. 处理无工作区、无 Scene 等页面级组合状态。
4. 根据布局选择 DesktopChatView 或 MobileChatView。

目标职责不包括：

- 直接编写 HTTP 请求。
- 重复实现 Agent 状态和 Workspace 业务规则。
- 在桌面与移动分支分别创建 mutations 或 Scene 副作用。
- 订阅并向下传递高频消息流或终端输出。

### 5.3 model

阶段 2 已提取当前 ChatPage 中的两组纯函数：

- `agentPanelRules.ts`：Agent panel 有效状态、released child 与 parent 判定。
- `workspaceTree.ts`：WorkspaceNode、WorkspaceTreeSnapshot 与 directory children 不可变合并。
- 后续其他不依赖 React、DOM、网络或平台的派生规则仍按同一归属评估，不在本阶段扩大迁移。

约束：

- model 不依赖组件、Hook 或请求客户端。
- 类型归属先核对，不为了移动函数而让 model 反向依赖 API DTO。
- 同一规则只保留一个实现，两个 View 不得复制。
- 规则提取时按项目现有测试方式补确定性用例。

### 5.4 hooks

- 查询 Hook：组织 Agent、策略、LACP、最近工作区等现有 query。
- 操作 Hook：组织发送、撤回、中断、完成任务、切换策略等现有 mutation 与结果提示。
- 专用控制器：组织 Scene runtime、Workspace/project、桌面分栏等成组状态。
- `useChatPageController`：只组合上述结果并提供稳定 actions/view model。

约束：

- 不将所有代码原样搬进一个超大 Hook。
- 不在 Hook 中写 JSX。
- 不让操作 Hook 之间形成隐式互相调用。
- 保持现有超时、取消、错误恢复与通知语义。

### 5.5 DesktopChatView

- 桌面工作目录、ConversationPane/TimelinePane、终端按需并列。
- 工作区和终端分栏开关、宽度调整、键盘可操作 separator。
- 桌面 Composer 与通信状态展示。
- 只拥有桌面局部 UI 状态和事件，不拥有独立业务数据源。

### 5.6 MobileChatView

- 聊天 / 工作区 / 执行 / 终端通过触摸 Tab 互斥展示。
- 默认聊天面板以消息流、任务状态、Composer 和关键动作为中心。
- 辅助面板切换不卸载共享 scene runtime owner。
- Composer 使用移动 presentation；附件、发送、停止、中断和确认触摸可达。
- 通信与 LACP 状态使用移动 inline 或等价容器，不照搬桌面 absolute 坐标。
- 只拥有移动 Tab 等局部 UI 状态，不拥有独立业务数据源。

### 5.7 目标文件路径与实施状态

以下路径表达目标落点；只有明确标为“已实施”的路径是当前源码事实，其余路径实施时应在现有目录内查重并保持项目命名：

```text
src/features/chat/model/agentPanelRules.ts             [已实施·阶段2]
src/features/chat/model/workspaceTree.ts               [已实施·阶段2]
src/features/chat/model/pendingOperationCounts.ts     [已实施·阶段3]
src/features/chat/hooks/useChatPageController.ts       [已实施·阶段3]
src/features/chat/hooks/useChatConfigOptions.ts       [已实施·阶段3]
src/features/chat/hooks/useChatWorkspaceController.ts  [已实施·阶段3]
src/features/chat/hooks/useDesktopChatLayout.ts       [已实施·阶段3]
src/features/chat/hooks/useSendChatMessage.ts         [已实施·阶段3]
src/features/chat/hooks/useRecallQueuedChatMessage.ts [已实施·阶段3]
src/features/chat/hooks/useSwitchAgentPolicy.ts       [已实施·阶段3]
src/features/chat/hooks/useInterruptAgent.ts          [已实施·阶段3]
src/features/chat/hooks/useCompleteCurrentTask.ts     [已实施·阶段3]
src/features/chat/hooks/useSceneCommunication.ts      [现有复用·不另建包装 Hook]
src/features/chat/components/DesktopChatView.tsx       [已实施·阶段4]
src/features/chat/components/MobileChatView.tsx        [已实施·阶段4]
src/features/chat/components/chatViewTypes.ts          [已实施·阶段4]
src/features/chat/components/ChatAgentHeader.tsx       [已实施·阶段4]
src/features/chat/components/ChatWorkspacePanel.tsx    [已实施·阶段4]
src/features/chat/components/ChatAgentComposer.tsx     [已实施·阶段4]
src/shared/layout/appShellNavigation.ts               [已实施·阶段1]
src/shared/layout/DesktopShellHeader.tsx               [已实施·阶段5]
src/shared/layout/MobileShellHeader.tsx                [已实施·阶段5]
src/shared/layout/ShellHeaderActions.tsx               [已实施·阶段5]
src/shared/layout/ShellAccountMenu.tsx                 [已实施·阶段5]
```

操作 Hook 按实际现有操作边界拆分，不要求机械地一个函数一个文件，但不得重新集中成无职责边界的大文件。

## 6. 导航与布局详细设计

### 6.1 桌面导航

- 保留现有 Agent、MCP、Skill、Memory、LLM、Compression、LACP、Tools、Settings、log。
- 保留顶部一级导航、Scene Tabs、新对话、账号区、工作区/终端开关和 Git footer。
- Electron 继续保留窗口拖拽、多窗口、托盘和 preload 能力；PC Web 不渲染 Electron-only 控件。

### 6.2 移动导航

```text
[新对话 / 可横滑 Scene Tabs                         ] [账号]
```

- 不显示主菜单下拉按钮。
- 不渲染系统配置一级菜单。
- 不渲染 Agent、LLM 等配置页的二级导航。
- Scene Tabs 继续提供返回 `/chat` 的导航闭环。
- 账号菜单只保留现有账号信息和退出登录，不新增配置入口。
- 路由和权限不变；隐藏菜单不能被视为安全控制。

### 6.3 桌面 Chat

```text
┌──────────────────────────────────────────────────────────┐
│ Agent tabs / 状态 / 策略与必要操作                       │
├────────────┬──────────────────────────────┬──────────────┤
│ 工作目录   │ Conversation + Execution     │ Terminal     │
│ 可调整宽度 │                              │ 可调整宽度   │
│            │ Composer                     │              │
└────────────┴──────────────────────────────┴──────────────┘
```

实际并列区域继续受现有面板可见性和终端 session 条件控制，不要求所有面板永远同时出现。

### 6.4 移动 Chat

```text
┌────────────────────────────────────┐
│ Agent tabs / 状态（可横滑）        │
├────────────────────────────────────┤
│ 聊天 | 工作区 | 执行 | 终端        │
├────────────────────────────────────┤
│ 当前唯一主面板                     │
│                                    │
├────────────────────────────────────┤
│ Composer（仅聊天面板）             │
└────────────────────────────────────┘
```

## 7. 状态归属与跨端不变量

| 状态或逻辑 | 唯一归属 | 禁止事项 |
|---|---|---|
| Runtime/session/auth/bootstrap | 现有共享 Runtime 模块 | 按端复制认证流程 |
| API/DTO/query keys | 现有 feature api | 新建 mobile API 或 query key |
| Scene attach/recovery/presence | 共享 Scene controller/runtime | View 各自 attach 或 heartbeat |
| Chat 权威状态与事件投影 | 现有 chatStore/coordinator/projection | 另建移动 reducer |
| Conversation/Timeline 高频状态 | 现有 UI projection stores | 提升到页面根 Context |
| 工作区/终端可见性偏好 | `panelVisibilityStore.ts` | 新建第二套偏好存储 |
| 桌面分栏宽度与拖拽 | 桌面布局 controller/View | Mobile View 感知桌面分栏 |
| 移动当前 Tab、菜单显隐 | 移动 View 或 Shell 子组件 | 写入业务 store |
| 平台能力与布局模式 | runtimeAccess / useRuntimeLayoutMode | 业务模块散落 UA 判断 |

### 跨端切换必须保持

1. 当前 scene、Agent、消息、工作区、终端与任务状态不变。
2. 不重复 attach、heartbeat、SSE 订阅、消息发送或持久化写入。
3. 不因为布局变化、移动辅助面板切换或临时离开 Chat 而停止 Agent 任务。
4. 后台恢复继续使用 replay、snapshot 或 reattach，不依赖可见渲染恢复正确性。
5. ChatPage 或等价 scene runtime owner 继续常驻；非 Chat 路由只隐藏，不销毁运行上下文。

## 8. 三态、主题与交互基线

- loading、empty、error 使用同一业务状态来源，由实际数据使用组件渲染适合当前端的表现。
- 保存、取消、重试、停止、中断、确认和错误恢复语义跨端一致。
- 新触及的背景、文字、边框和状态样式使用 `app-*` token 或 `shared/theme/classes.ts`。
- 终端、代码高亮和外部文档渲染继续按现有例外边界处理。
- 移动主要操作必须触摸可达，并检查横滑、软键盘遮挡、安全区和横向溢出。
- 桌面分栏保留键盘操作与 aria 属性，不因抽 View 降低可访问性。
- 不采用全局 `min-width: 1280px` 一类桌面锁宽保证布局。

## 9. 性能与资源边界

- 保持状态最小订阅范围，避免新 controller 造成高频整页重绘。
- 不为拆分视图而复制大型 runtime 对象或消息数组。
- 保持现有事件缓冲、projection、虚拟列表、xterm 与有界缓存机制。
- 所有新增订阅、定时器、事件监听、Observer 和数据流必须在卸载时释放。
- 没有实测或明确规模依据时，不新增 Worker、额外虚拟化、container query 或缓存体系。
- 保持前台可见延迟、后台恢复与主线程 long task 的现有项目验收基线。

## 10. 分阶段修改计划

### 阶段 0：建立可对照基线

工作：

1. 记录当前桌面和移动导航、Chat 布局与关键操作。
2. 运行现有构建和测试，区分历史失败与后续重构回归。
3. 建立 Scene、消息、工作区、终端和布局切换的最小回归清单。

门禁：保留命令结果与未验证项，不把未执行检查写成通过。

### 阶段 1：独立实施移动导航精简

工作：

1. 调整 AppShell 导航模型和移动 Header 渲染。
2. 移动不渲染系统配置一级菜单、log、Settings 和配置二级导航。
3. 只有 Chat 时移除移动主菜单按钮，保留 Scene Tabs、新对话和账号。
4. 桌面导航与 Electron 行为不变。
5. 同步当前生效需求文档，明确这是入口隐藏而非权限控制。

门禁：移动只显示对话导航；桌面全部菜单不变；无隐藏但可聚焦的配置链接。

### 阶段 2：提取纯规则并补测试（已完成）

实际结果：Agent panel 与 Workspace tree 规则已迁移到 model，新增 `scripts/chat-page-rules.test.mjs` 7 项测试；typecheck、build、Chat 持久化、Agent 缓存和 UI 隔离阶段复跑通过。

工作：

1. 提取适合独立验证的 Agent panel 与 Workspace tree 纯规则。
2. 核对类型依赖，保持 model 不依赖 UI 和请求。
3. 按现有 `node --test + vite ssrLoadModule` 方式补确定性测试。

门禁：规则输入输出不变，ChatPage 不再重复实现同一规则，构建和测试通过。

### 阶段 3：拆共享用例 Hooks 与 controller（已完成）

实际结果：已建立 `useChatPageController` 唯一组合入口，抽出配置查询、Workspace、桌面布局、发送、撤回、策略切换、中断与完成任务专用 Hooks；按 Agent pending 计数进入 model。保留现有 Scene attach/recovery 与持久化父层，没有另建 Scene 包装 Hook。typecheck、build、8 项规则、3 项布局、持久化、Agent 缓存、Focus、Auth 和导航测试通过；UI 隔离其余 26 项通过，但 TimelineStore 计时断言在批量与独立复跑中均未通过，作为既有性能基线问题保留。

工作：

1. 按 Scene、Workspace、查询和操作边界提取专用 Hook。
2. 使用 `useChatPageController` 组合，保留当前 JSX 渲染分支。
3. 保持所有副作用在共享父层，保持现有错误和恢复语义。

门禁：页面外观不变；发送、撤回、中断、完成任务、策略切换、Scene 恢复、工作区和终端通过回归。

### 阶段 4：拆 DesktopChatView 与 MobileChatView（已完成）

实际结果：双视图和共享展示适配组件已落地；ChatPage 仅创建一个 controller 并保留页面级 fallback 与 Scene 副作用。新增 `scripts/chat-view-composition.test.mjs` 3 项，验证 View 不创建 query/mutation/controller/Scene communication。typecheck、build、规则、布局、组合、持久化、Agent 缓存和 UI 隔离 27/27 均通过。

工作：

1. 将桌面与移动 JSX 分别迁移到目标 View。
2. 复用共享 controller、model、业务组件和 actions。
3. 必要时提取共享 Agent header 或会话组合组件，但不为了数量机械拆文件。
4. 保持 ConversationPane/TimelinePane 的细粒度订阅与稳定回调边界。

门禁：布局切换不重建业务控制器；无重复请求/订阅；桌面多栏与移动单面板行为一致于设计。

### 阶段 5：收敛 AppShell 展示组件（已完成）

实际结果：AppShell 降至 236 行，Desktop/Mobile Header、共享动作与账号菜单已拆分；导航/Shell 组合测试增至 5 项并通过，typecheck、build、视图组合、Runtime Auth 与 diff check 通过。UI 隔离其余 26 项通过，TimelineStore 既有计时断言本批未通过，保留为后续性能基线问题。

工作：

1. 拆 DesktopShellHeader 与 MobileShellHeader。
2. 共用同一导航模型和 active 语义。
3. 账号、Git footer、Electron 拖拽按实际复杂度拆分，不机械增加文件。

门禁：路由、Scene Tabs、账号、Electron 拖拽和 ChatPage 常驻行为无回归。

### 阶段 6：样式、验证与工程记忆同步（代码与静态检查完成，E2E 由用户负责）

实际结果：新 View/Header 主题 token 已统一，视图组合测试增至 4 项；typecheck、build 和主要回归通过。两项未通过问题见本文验证边界，未宣称全部测试通过。用户明确端到端测试由其负责，Agent 已停止浏览器仿真与设备验证。

工作：

1. 统一本次触及区域的主题 token。
2. 执行完整构建、规则测试和现有多端相关回归。
3. 执行 PC/移动浏览器矩阵与关键业务流程验收。
4. 按实际落地结果更新本仓库 AGENTS.md、DESIGN.md，以及工作区根 AGENTS.md 与 `.agent/01~04` 正式工程记忆。

门禁：只有实际实现的规则才能写成当前事实；未执行的真实设备项目必须明确列出。

## 11. 验证计划

### 11.1 工程检查

```bash
npm run typecheck
npm run build
npm run test:chat-persistence
npm run test:chat-agent-cache
npm run test:chat-ui-isolation
npm run test:runtime-auth
npm run test:focus-context
npm run test:app-shell-navigation
npm run test:chat-page-rules
npm run test:chat-layout
npm run test:chat-view-composition
```

如触及历史消息或新增规则，再运行对应现有脚本和新增确定性测试。

### 11.2 多端矩阵

| 端 | 最低验证范围 |
|---|---|
| Electron | 桌面导航、窗口拖拽、多窗口/托盘相关回归、Chat 多栏、后台恢复 |
| PC Web | Chrome/Edge；宽屏、1024 附近、768 附近；导航、多栏、分栏、键盘操作 |
| Mobile Web | 手机 Chrome 与 Safari；常见手机宽度、横竖屏、触摸、软键盘、安全区、后台恢复 |
| 布局切换 | PC 窗口缩放与旋转；保持 scene/Agent/任务，无重复 attach 或消息 |

### 11.3 业务回归

- 发送、撤回、附件、停止/中断、确认和完成任务。
- Scene 首次 attach、切换、后台恢复、SSE gap replay 与 snapshot resync。
- 工作区打开/刷新、目录懒加载、未保存修改确认。
- 终端创建、输出、复制、滚动和停止。
- Agent 切换、released child 状态和策略切换。
- 移动配置菜单不存在，Chat/Scene Tabs/新对话/账号可用，桌面菜单完整。

### 11.4 最终静态验证记录

- 通过：typecheck、production build（2041 modules）、`git diff --check`。
- 通过：导航/Shell 5 项、纯规则 8 项、布局 3 项、视图组合/主题 4 项、ChatBubble 持久化 9 项、Agent 缓存 14 项、Focus Context 12 项、Runtime Auth 7 项、多 Agent 隔离 2 项、projection 4 项、conversation history 11 项。
- 未通过：`chat-ui-isolation` 27 项中 26 项通过，TimelineStore 计时断言失败；该问题在阶段 0 已出现，不能写成稳定全绿。
- 未通过：`chat-execution-interaction-regressions` 10 项中 9 项通过，pendingInteraction 断言失败；本次未修改其直接加载的业务模块，且不将其未经验证地宣称历史一直失败。
- 构建警告：Browserslist 数据过期提示和大 chunk 提示仍存在，不构成本次构建失败。
- 端到端：按用户要求停止，由用户执行 PC 浏览器、移动浏览器、真实设备和 Electron 验收。

## 12. 风险与回退

| 风险 | 控制方式 |
|---|---|
| 拆 Hook 时改变依赖数组或 effect 生命周期 | 小步提取，先保持 JSX 不变，逐步回归 Scene 与恢复链路 |
| 两个 View 各自创建业务副作用 | controller 只在 ChatPage 父层创建，代码审查禁止 View 拥有 runtime 控制器 |
| 高频数据上提导致整页重绘 | 保留现有 projection/store 子树订阅，不引入大 Context |
| 桌面与移动操作行为漂移 | 共用 model 规则与操作 Hook，禁止复制请求和判定 |
| 移动菜单隐藏影响路由/权限预期 | 明确仅隐藏入口，不改 guard；验收桌面与移动导航差异 |
| 一次性大改难以定位回归 | 每阶段独立修改与验证，可按阶段单独回退 |

## 13. 完成定义

只有同时满足以下条件，才能把本设计标记为已实施：

1. 三端继续共享同一业务 Renderer 和 Runtime 语义。
2. Mobile Web 只展示对话相关导航，桌面配置菜单完整。
3. ChatPage 不再同时承载全部业务规则、操作与两套大 JSX；controller、model、hooks 和 View 职责清晰。
4. Desktop/Mobile View 不复制业务数据源、请求、规则或 Scene 副作用。
5. 布局切换和移动辅助面板切换不影响任务、消息、终端、presence 与恢复。
6. 构建与相关测试通过，多端验证矩阵有真实执行记录。
7. 当前工程记忆已按实际源码落地结果同步，无计划路径冒充现有路径。

## 14. 当前状态声明

## 15. 用户验收反馈修复（已实施）

用户实机反馈后补充完成两项修复：

1. 移动“执行”由直接渲染 `ExecutionMonitorPanel` 改为复用 `TimelinePane`，恢复 `LLM TimeLine / 问题列表` 双 Tab，并传递与桌面一致的 taskId 和 Agent 上下文。
2. 移动目录树滚动容器改为允许双向触摸 pan；新增文件“复制到对话”按钮和 550ms 长按复制，移动超过 10px 取消长按。共享父层通过 `model/composerText.ts` 将路径追加到当前 Agent 的 Composer draft，Mobile View 切回聊天面板；桌面 HTML5 drag 保留，移动不依赖剪贴板权限。

验证：typecheck、production build（2043 modules）、移动交互 4 项、视图组合 4 项、Focus Context 12 项、纯规则 8 项、Chat 持久化 9 项、`git diff --check` 均通过。按用户要求未做浏览器或设备端到端测试，实机结果仍由用户验收。

本文是多端前端目标设计与执行计划。当前代码实施、用户反馈修复、工程记忆同步和静态回归已完成；此前两项未通过测试问题仍按验证边界记录，真实多端端到端验收由用户负责，完成用户验收前不把本设计标记为全面验收通过。
