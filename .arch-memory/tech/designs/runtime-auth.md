# runtime-auth · 技术设计

## 会话失效处理
- 方案：带 auth_ code 的 401、心跳 401、SSE auth_invalid 统一由 shared/api/runtimeAuthInvalidation 单点通知；RuntimeAuthGate 收到后切到 login，依靠子树卸载停止全部轮询
- 不变量：通知按请求发出时的 Token 去重
- 禁止：组件或 feature 不得自行根据 401 清除 Token 或跳转
