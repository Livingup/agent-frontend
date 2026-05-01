# Spread AI Web Frontend

独立 Web 前端项目，作为 AgentRuntime 的浏览器端用户界面。该目录是独立 Git 项目，不与后端仓库共享提交历史。

## 技术栈

- React + TypeScript + Vite
- TailwindCSS
- TanStack Query
- Zustand
- react-virtuoso
- react-markdown + remark-gfm

## 产品区域

1. **系统设置**：模型、服务商、API Key 等系统资源用户数据。
2. **AI Studio**：Agent 定义管理、Skill 查看、MCP 服务配置、系统提示词模板配置、工具目录查看。
3. **AI 对话界面**：用户输入工作目录、选择 Agent，并通过工具事件驱动的对话窗口与 Agent 协作。

## Chat UI 设计原则

- 主链路以完整工具调用事件、生命周期消息和独立终端流为核心。
- 不渲染半个 LLM tool_use；Runtime 解析并校验完整工具调用后才推送 `tool_call_started`。
- 命令输出流通过 `terminal_session_id` 进入右侧终端面板，不进入 Markdown 聊天气泡。
- 文件读取、文件修改、命令执行等工具通过工具活动流展示开始、参数预览、完成状态和错误信息。
- 大 diff、大工具输出、大命令输出只展示 preview，完整内容后续通过 artifact/cursor 接口读取。
- 生命周期消息通过 `agent_lifecycle` 派生的 `lifecycle_frontend_message` 和 `ask_user_requested` 进入主对话区。
- LLM token streaming 仅作为兼容非工具化 Agent 或 debug/fallback 能力预留，不作为第一版主链路。

## 目录结构

```text
src/
├── app/                         # 路由入口
├── shared/                      # 通用 API、布局、基础组件
└── features/
    ├── chat/                    # 工具事件驱动的对话界面
    ├── settings/                # 系统设置
    └── studio/                  # AI Studio
```

## 开发命令

```bash
npm install
npm run dev
npm run typecheck
npm run build
```
