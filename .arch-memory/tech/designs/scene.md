# 场景 scene · 技术设计

## 场景切换与 presence
- 方案：ChatPage 常驻 AppShell；工作目录树、场景列表、终端与执行监控在 Chat 内部切换，不卸载 scene runtime owner（依据 TECH-01）。
- 方案：页面 unload 用 sendBeacon detach；切换工作区先 detach 旧 scene 再 attach 新 scene（依据 SCENE-01）。
- 方案：显式停止走 stopScene；单个 Agent 停止走 interruptAgentInstance；完成当前任务走 completeCurrentSceneTask（依据 SCENE-02）。
- 方案：Scene 通信管理器按 sceneId 独立持有 SSE、heartbeat、retry timer 与 gap replay buffer；场景关闭或切换时统一清理。
- 不变量：关闭窗口、切后台、切路由与普通 detach 不得调用 stopScene（依据 SCENE-01）。

## 多标签页
- 方案：sceneClaimRegistry 使用 localStorage 加 BroadcastChannel 做同源标签页 claim；新标签页通过 ping-pong 探测，500ms 未响应视为无主。
- 不变量：claim 只用于同源标签页协调，不得当作跨设备或后端独占锁（依据 SCENE-03）。
- 禁止：claim 机制不得启动定时器或心跳后台任务。
