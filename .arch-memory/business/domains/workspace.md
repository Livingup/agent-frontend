# 工作区文件 workspace

## 需求约束
- WORKSPACE-01 项目记忆仅限管理当前项目根目录下的 .spread-ai/memory/<agent-id>/memory.md；workspace 身份必须来自当前 scene UI store，不得从 localStorage、路径猜测或本地文件系统恢复。
- WORKSPACE-02 项目记忆读取与保存必须走 Runtime workspace 域 HTTP API，不得直接读写本地路径。
- WORKSPACE-03 项目记忆保存必须携带读取时返回的 SHA256；版本不一致时必须提示外部更新，不得覆盖。
- WORKSPACE-04 项目记忆存在未保存修改时，路由离开与窗口关闭必须拦截确认。
