# 应用交互 app-interaction

- 方案：确认与持久通知统一由 AppInteractionProvider 提供；调用方使用 useAppConfirm 与 useAppNotification。
- 方案：确认调用方必须快照业务目标、阻止重复请求，并在用户确认后重新校验目标与前置条件。
- 方案：关闭确认 modal 时由共享层完成 exactly-once 结算、焦点圈定与恢复；不得用窗口 blur/focus 或定时 focus 作为正常路径。
- 不变量：生产 Renderer 禁止 alert、confirm、prompt、window.*、globalThis.* 与 Electron 主进程原生弹窗；beforeunload 浏览器协议确认是唯一例外。
- 不变量：确认队列上限 16；通知同时可见 6 条、待展示 24 条，超限必须淘汰最旧项。
- 禁止：业务组件不得自建阻塞式确认层或直接调用平台原生对话框。
