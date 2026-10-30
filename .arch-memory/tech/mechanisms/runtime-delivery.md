# Runtime 交付 runtime-delivery

- 方案：三端一次只面向一个被选中的 Runtime base URL；认证与引导由 RuntimeAuthGate 统一承载。
- 方案：桌面端安装包发布脚本（package-win.mjs）自动化构建外部 SDK（louyi-codex 与 multi-protocol-llm-client）Wheel 并安装，联动后端 PyInstaller 编排 Sidecar 二进制交付。
- 方案：普通 REST 使用 Bearer Authorization；query-string token 仅限 EventSource、文件下载、sendBeacon/detach 等无法携带 header 的浏览器 API。
- 方案：release 浏览器使用 window.location.origin 作为 Runtime API base；Vite /api proxy 与 localStorage 保存地址只属于开发与诊断路径。
- 方案：packaged Electron 主进程从 userData/runtime-config/agent_runtime.yaml 派生 Runtime base URL，等待 /api/health ready 后创建主窗口，并通过 preload 暴露只读 URL。
- 方案：Electron renderer 的 REST 与 SSE 使用相对 /api/*，经 app://renderer/api/* 进入主进程 broker；renderer 不得解析成 127.0.0.1 绝对地址。
- 方案：主进程 broker 为 REST 与 SSE 使用独立 Node HTTP(S) agent；REST 具备 timeout、abort 转发与 active_rest/active_sse 日志。
- 方案：桌面后端单例：主进程经共享状态文件、启动锁与客户端心跳维持同一用户仅一个后端实例；仅当状态文件记录的 host、port、baseUrl 与 config 路径和当前 YAML 派生目标一致时复用既有后端。
- 方案：关闭主窗口只隐藏到系统托盘，主进程与后端继续运行；仅托盘菜单退出或真正退出应用时停止后端并清理状态文件。
- 不变量：辅助窗口（openNewWindow、PDF 窗口、同源 window.open）关闭时必须真正销毁，不得隐藏到托盘。
- 不变量：packaged renderer 不得由 localStorage、VITE_*、.env 或猜测端口决定 Runtime URL。
- 不变量：Electron 主窗口必须保持 contextIsolation=true、nodeIntegration=false、sandbox=true、backgroundThrottling=false；renderer 只能经 preload 的 window.spreadDesktop 使用桌面能力。
- 禁止：不得把 SSE 长连接压回 renderer 的单一 HTTP/1.1 host 连接池。
