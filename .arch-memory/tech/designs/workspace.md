# 工作区文件 workspace · 技术设计

## 项目记忆
- 方案：Memory 页面的 workspace 身份来自当前 scene UI store 的 currentWorkspacePath；页面只管理 .spread-ai/memory/<agent-id>/memory.md（依据 WORKSPACE-01）。
- 方案：列表、读取与保存分别走 /api/workspaces/memory/list、read、save，保存请求携带 expected_sha256（依据 WORKSPACE-02、WORKSPACE-03）。
- 方案：保存成功后以响应 SHA256 重置基线；外部更新导致 SHA256 不一致时提示冲突并要求重新读取。
- 方案：有未保存修改时通过 beforeunload 与路由拦截确认离开（依据 WORKSPACE-04）。
- 不变量：Memory 页面不得从 localStorage、路径猜测、Node/Electron 文件系统或直接本地路径读写恢复内容（依据 WORKSPACE-01）。

## 工作目录
- 方案：WorkspaceTree 通过 /api/workspaces/tree 与 /api/workspaces/git-status 读取当前工作区。
- 方案：工作目录由用户在 Chat Composer 输入，切换时由 ChatPage 负责 detach 旧 scene presence。
