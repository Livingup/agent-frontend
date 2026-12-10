# Spread AI — Agent-Frontend

**Spread AI** 三端同构工作台与 Electron 桌面壳仓库（TypeScript + React 18 + Vite + Zustand + TanStack Query + Tailwind CSS + Electron），承载全平台第 28 个业务域 `app_shell` 及全部前端交互视图，为本机多 Agent 协作运行时提供 **Desktop / Browser Web / Mobile-Web 三端统一交互、单场景高吞吐 SSE 状态投影、桌面安全代理 Broker 与高频流式渲染治理**。

> **Spread AI 开源生态一览**
> - **AgentRuntime**：多 Agent 协作运行时后端（27 个后端域）— `https://gitee.com/mindloop/agentruntime`
> - **Agent-Frontend（本仓库）**：三端同构工作台与 Electron 桌面打包流水线（180+ 个 TS/TSX 模块、29 套前端自动化测试）
> - **Codebase RAG**：Git 感知多模态代码语义知识库 MCP 服务 — `https://gitee.com/mindloop/codebase-rag`
> - **LACP**：跨设备 / 跨应用 Agent 协作注册中心协议服务 — `https://gitee.com/mindloop/lacp`

---

## 一、核心架构设计

1. **严格三端同构与常驻工作台（`GBL-04` / `GBL-06`）**
   - `Electron Desktop`、`Browser Web` 与 `Mobile-Web` 共享同一套业务 Renderer；平台差异严格收敛在 `runtimeAccess.ts`、`AppShell`、共享布局原语与展示适配器四处，业务服务、API Client 与 Reducer 零平台分支。
   - `/chat` 主工作台、PTY 终端面板、Composer 与 SSE 事件流保持常驻挂载，切换至配置类路由仅隐藏不卸载，保障任务流与局部草稿零丢失。
2. **单一业务状态权威与单通道 SSE 增量水合（`GBL-01` ~ `GBL-03`）**
   - 单场景业务状态仅以 `chatStore` 为唯一权威，左右分栏各自订阅 `conversationUiStore` 与 `timelineUiStore`；
   - 执行时间线仅由 `chatEventCoordinator` + `executionProcess` 消费后端 `communication` 单场景 SSE 流产出，支持断线 `after_seq` 游标追平与幂等气泡持久化队列。
3. **Electron 安全沙箱与主进程双连接池 Broker**
   - 主窗口严格开启 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，预加载脚本 `preload.cjs` 仅暴露最小受控桥 `window.spreadDesktop`。
   - Renderer 请求统一走同源 `app://renderer/api/*` 进入主进程代理（`electron/main.mjs`），主进程为 REST 与长连接 SSE 物理隔离独立 Node `http.Agent` 连接池，彻底消除 SSE 占满 Chromium 单源连接上限导致的请求饥饿；同时通过共享状态文件、启动锁与心跳管理单实例 `spread-ai-runtime` Sidecar 及系统托盘生命周期。
4. **高频流式渲染防线与同源性能监控**
   - 消息流与 LASP 群聊采用 `react-virtuoso` 虚拟列表与「条数 + UTF-8 字节」双预算工作集回收；场景关闭立即触发 `releaseWorkingSet` 并以 `generation` 拦截过期异步回灌。
   - 长 Markdown 解析下沉至独立 Web Worker（`markdownRender.worker.ts`），HTML 内容经惰性 `DOMParser` 白名单节点重建防御 XSS/mXSS；xterm 终端按 chunk ID 去重并执行热/温/冷三级字节预算裁剪。
   - 内置 Web Vitals、Long Task、React `Profiler` 与流式延迟采集，与后端对齐同源 Schema v1 落盘 `frontend-performance.jsonl`（按字节实时轮转）。
5. **独立 `/lasp-hub` 跨端消息路由聚合窗口**
   - 以隔离于主 `AppShell` 之外的单例辅助窗口承载全局跨端多 Agent 群聊与七态派单队列投影（澄清/双重授权卡片 `RoutingClarificationCard`、右侧在途队列 `OutboundDispatchList`、输入栏上方零间距排队区 `WaitingDispatchQueue`），关闭窗口即彻底销毁进程不驻留托盘。

---

## 二、目录结构

```text
agent-frontend/
├── src/
│   ├── app/                  # 路由装配与启动入口（RuntimeAuthGate -> AppShell -> 业务子路由）
│   ├── features/
│   │   ├── chat/             # 常驻对话工作台、SSE 协调器、时间线、工作区树与 xterm 终端
│   │   ├── lasp-hub/         # 跨端消息路由中心独立窗口、七态派单投影与游标翻页
│   │   ├── agents/           # Agent 定义与能力装配管理
│   │   ├── prompts/          # 可复用系统提示词片段与运行时动态变量
│   │   ├── llm/              # Model / Provider / Execution Policy 三层模型治理
│   │   ├── tools/            # 工具目录、独立 GPT 生图注册表与 5 种官方联网协议绑定
│   │   ├── mcp/              # MCP 服务生命周期（persistent / on_demand）、并发闸门与连通探测
│   │   ├── skills/           # 本地 SKILL.md 资产发现与分组管理
│   │   ├── context-compression/ # T0/T1/T2 压缩策略与内脑设置
│   │   ├── lacp/             # LACP 注册中心客户端设置与连接诊断
│   │   ├── memory/           # 工作区项目记忆 memory.md 查看与编辑
│   │   ├── settings/         # PostgreSQL 共享配置库、阿里云 OSS、局域网暴露面与只读系统快照
│   │   └── logs/             # 11 类存储四层生命周期盘点、LLM HTTP 留痕检索与气泡清理
│   └── shared/               # 统一 HTTP/SSE 客户端、Runtime 地址解析、Design Tokens 与前端性能监控
├── electron/                 # Electron 主进程（main.mjs）、安全 preload、双池代理与桌面性能日志写盘器
└── scripts/                  # Windows 全量打包流水线（package-win.mjs / NSIS 补丁）与 29 套自动化测试
```

---

## 三、本地开发与测试

### 1. 环境要求
- Node.js `>= 18`、npm `>= 9`
- 配套后端源码开发态默认监听 `http://127.0.0.1:18000`（使用开发沙箱 `~/.spread-ai-dev`，与正式安装版数据隔离）

### 2. 安装与开发启动

```powershell
npm install

# 浏览器 Web 开发模式（Vite 默认 5173，代理连接本机开发态后端）
npm run dev

# Electron 桌面壳开发模式
npm run electron:dev
```

### 3. 类型检查、生产构建与单元测试

```powershell
# TypeScript 全量编译检查 + Vite 生产包构建
npm run typecheck
npm run build

# 运行前端状态隔离、流式性能、认证失效与桌面桥接等自动化测试套件
npm run test:chat-persistence
npm run test:chat-agent-cache
npm run test:runtime-auth
npm run test:chat-stream-performance
npm run test:performance-monitoring
```

---

## 四、Windows 桌面正式版全量打包

在配套后端仓库 `../agentruntime` 与多协议 SDK `../../llm-sdk/pythonsdk` 就绪时，可执行一键打包：

```powershell
npm run package:win
```

`scripts/package-win.mjs` 将依次构建前端静态包、编译安装 `multi-protocol-llm-client` Wheel、通过 PyInstaller 生成 `spread-ai-runtime.exe` Sidecar（内嵌内置运维与初始化向导 Skills）、注入 NSIS 解压容错补丁，并在 `release/` 目录产出免安装单文件版 `Spread AI <version>.exe` 与安装包 `Spread AI Setup <version>.exe`。
