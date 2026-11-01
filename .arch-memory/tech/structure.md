# 项目结构地图

## 域映射
```text
src/main.tsx                                          [公共]
src/app/router.tsx                                    [公共]
src/shared/**                                         [公共]
src/features/chat/api/agentRuntimeApi.ts              [公共]
src/features/chat/api/agentRunsApi.ts                 [agent_execution]
src/features/chat/api/communicationApi.ts             [conversation_message]
src/features/chat/api/conversationHistoryApi.ts       [conversation_message]
src/features/chat/api/focusContextApi.ts              [focus_context]
src/features/chat/api/sceneApi.ts                     [scene]
src/features/chat/api/fileResourceApi.ts              [file_resource]
src/features/chat/api/workspacesApi.ts                [workspace]
src/features/chat/model/attachments.ts                [file_resource]
src/features/chat/model/chatStore.ts                  [公共]
src/features/chat/model/agentEvents.ts                [公共]
src/features/chat/model/chatTypes.ts                  [公共]
src/features/chat/model/chatPanelUiStore.ts           [公共]
src/features/chat/model/conversationUiStore.ts        [conversation_message]
src/features/chat/model/conversationProjection.ts     [conversation_message]
src/features/chat/model/conversationHistory.ts        [conversation_message]
src/features/chat/model/messageListHydration.ts       [conversation_message]
src/features/chat/model/agentUiProjection.ts          [agent_execution]
src/features/chat/model/timelineUiStore.ts            [agent_execution]
src/features/chat/model/inspectorUiStore.ts           [focus_context]
src/features/chat/model/focusProblemView.ts           [focus_context]
src/features/chat/model/sceneStore.ts                 [scene]
src/features/chat/model/workspaceStore.ts             [workspace]
src/features/chat/runtime/chatEventCoordinator.ts     [公共]
src/features/chat/runtime/chatEventRouter.ts          [公共]
src/features/chat/runtime/runtimeConfig.ts            [公共]
src/features/chat/runtime/sceneCommunication.ts       [scene]
src/features/chat/runtime/executionProcess.ts         [agent_execution]
src/features/chat/runtime/conversationEventProjector.ts [conversation_message]
src/features/chat/runtime/agentScopedChatBubbleRehydration.ts [conversation_message]
src/features/chat/runtime/chatBubblePersistenceQueue.ts [conversation_message]
src/features/chat/runtime/chatBubblePersistenceOutbox.ts [conversation_message]
src/features/chat/runtime/userVisibleToolResults.ts   [tool]
src/features/chat/sceneClaimRegistry.ts               [scene]
src/features/chat/hooks/useConversationHistory.ts     [conversation_message]
src/features/chat/hooks/useAgentUiProjection.ts       [agent_execution]
src/features/chat/hooks/useFocusContextQuery.ts       [focus_context]
src/features/chat/hooks/useChatBubblePersistence.ts   [conversation_message]
src/features/chat/hooks/useSceneCommunication.ts      [scene]
src/features/chat/components/ChatPage.tsx             [scene]
src/features/chat/components/ConversationPane.tsx     [conversation_message]
src/features/chat/components/MessageList.tsx          [conversation_message]
src/features/chat/components/Composer.tsx             [conversation_message]
src/features/chat/components/TimelinePane.tsx         [agent_execution]
src/features/chat/components/ExecutionMonitorPanel.tsx [agent_execution]
src/features/chat/components/TerminalPanel.tsx        [terminal]
src/features/chat/components/TerminalPanelContainer.tsx [terminal]
src/features/chat/components/terminalXtermPresentation.ts [terminal]
src/features/chat/components/SceneSelector.tsx        [scene]
src/features/chat/components/SceneTabsBar.tsx         [scene]
src/features/chat/components/WorkspaceTree.tsx        [workspace]
src/features/chat/components/PdfViewerPage.tsx        [file_resource]
src/features/chat/components/LacpInstanceRegistrationToggle.tsx [lacp]
src/features/chat/components/LacpStatusOverlay.tsx    [lacp]
src/features/chat/components/FocusContext/**          [focus_context]
src/features/chat/components/RuntimePolicySwitcher.tsx [llm]
src/features/agents/**                                [agent_definition]
src/features/prompts/**                               [agent_definition]
src/features/skills/**                                [skill]
src/features/mcp/**                                   [mcp]
src/features/tools/ToolsPage.tsx                      [tool、web_tools]
src/features/tools/ImageGenerationLlmRegistryPanel.tsx [image_generation]
src/features/llm/**                                   [llm]
src/features/lacp/**                                  [lacp]
src/features/logs/**                                  [logs_management]
src/features/memory/**                                [workspace]
src/features/settings/SettingsPage.tsx                [cloud_user_config]
src/features/settings/settingsApi.ts                  [公共]
src/features/context-compression/ContextCompressionPage.tsx [agent_execution、focus_context]
src/features/context-compression/contextCompressionApi.ts [agent_execution、focus_context]
src/features/context-compression/**                   [focus_context]
src/features/studio/studioApi.ts                      [公共]
electron/**                                           [公共]
scripts/runtime-auth-invalidation.test.mjs            [auth]
scripts/focus-context-view.test.mjs                   [focus_context]
scripts/conversation-history.test.mjs                 [conversation_message]
scripts/conversation-history.browser.mjs              [conversation_message]
scripts/fixtures/conversation-history-renderer.tsx    [conversation_message]
scripts/chat-*.test.mjs                               [公共]
scripts/*.mjs                                          [公共]
package.json                                          [公共]
```

## 节点标注
```text
src/shared/layout/AppShell.tsx                        TECH-01 [公共·Chat 常驻与路由外壳]
src/shared/runtime/RuntimeAuthGate.tsx                RUNTIME-AUTH-01 → mechanisms/runtime-delivery
src/shared/api/runtimeAccess.ts                       → mechanisms/runtime-delivery
src/shared/api/httpClient.ts                          → mechanisms/runtime-delivery
src/shared/api/sseClient.ts                           → mechanisms/runtime-delivery
src/shared/interaction/AppInteractionProvider.tsx     → mechanisms/app-interaction
src/shared/theme/classes.ts                           TECH-07
src/features/chat/runtime/chatEventCoordinator.ts     → mechanisms/runtime-event-stream FOCUS_CONTEXT-01 FOCUS_CONTEXT-03 [focus_context·问题列表缓存失效]
src/features/chat/runtime/sceneCommunication.ts       → mechanisms/runtime-event-stream [scene·场景通信运行时]
src/features/chat/model/chatStore.ts                  → mechanisms/runtime-event-stream
src/features/chat/runtime/chatEventRouter.ts          → mechanisms/runtime-event-stream
src/features/chat/model/conversationUiStore.ts        COMMUNICATION-04 → mechanisms/runtime-event-stream
src/features/chat/hooks/useAgentUiProjection.ts       [agent_execution·按 Agent scope 投影]
src/features/chat/model/agentUiProjection.ts          AGENT_EXECUTION-01
src/features/chat/model/timelineUiStore.ts            AGENT_EXECUTION-01
src/features/chat/runtime/executionProcess.ts         AGENT_EXECUTION-04 FOCUS_CONTEXT-08 [agent_execution·执行聚合；focus_context·压缩类型解析与状态文案]
src/features/chat/components/ExecutionMonitorPanel.tsx FOCUS_CONTEXT-08 [agent_execution·LLM 与工具流水；focus_context·云端压缩与 T2 全局压缩标识展示]
src/features/chat/runtime/chatBubblePersistenceQueue.ts TECH-03
src/features/chat/runtime/chatBubblePersistenceOutbox.ts TECH-03
src/features/chat/hooks/useChatBubblePersistence.ts   TECH-03
src/features/chat/runtime/conversationEventProjector.ts [conversation_message·事件到会话消息投影]
src/features/chat/runtime/agentScopedChatBubbleRehydration.ts [conversation_message·按 Agent 恢复已持久化气泡]
src/features/chat/components/MessageList.tsx          COMMUNICATION-03
src/features/chat/components/ChatPage.tsx             SCENE-01 SCENE-02 FOCUS_CONTEXT-03 AGENT_EXECUTION-05
src/features/chat/sceneClaimRegistry.ts               SCENE-03
src/features/chat/hooks/useFocusContextQuery.ts       FOCUS_CONTEXT-02 FOCUS_CONTEXT-05
src/features/chat/api/focusContextApi.ts              FOCUS_CONTEXT-04 FOCUS_CONTEXT-07 [focus_context·问题与分段结论历史 DTO]
src/features/context-compression/contextCompressionApi.ts FOCUS_CONTEXT-06 AGENT_EXECUTION-06
src/features/context-compression/ContextCompressionPage.tsx AGENT_EXECUTION-06 [agent_execution·全局云端流内压缩策略组配置面板]
src/features/chat/model/attachments.ts                FILE_RESOURCE-01 FILE_RESOURCE-02
src/features/chat/components/TerminalPanel.tsx        TERMINAL-01
src/features/chat/components/terminalXtermPresentation.ts TECH-02 TECH-04
src/features/agents/AgentsPage.tsx                    AGENT_DEFINITION-01 AGENT_DEFINITION-02
src/features/settings/SettingsPage.tsx                CLOUD_USER_CONFIG-01 CLOUD_USER_CONFIG-02
src/features/tools/ImageGenerationLlmRegistryPanel.tsx IMAGE_GENERATION-01 IMAGE_GENERATION-02
src/features/tools/ToolsPage.tsx                      WEB_TOOLS-01 [tool·工具目录与设置容器]
src/features/lacp/LacpPage.tsx                        LACP-01
src/features/chat/components/LacpInstanceRegistrationToggle.tsx LACP-02
src/features/llm/LlmPage.tsx                          LLM-01 LLM-04 LLM-05
src/features/llm/CodexAccountPanel.tsx                LLM-02 LLM-03
src/features/logs/LogsPage.tsx                        LOGS-01 LOGS-03 LOGS-04
src/features/mcp/McpPage.tsx                          MCP-01
src/features/skills/SkillsPage.tsx                    SKILL-01 SKILL-02 SKILL-03
src/features/memory/MemoryPage.tsx                    WORKSPACE-01 WORKSPACE-02 WORKSPACE-03
src/features/memory/memoryDraftGuard.ts               WORKSPACE-04
electron/main.mjs                                     → mechanisms/runtime-delivery
electron/preload.cjs                                  → mechanisms/runtime-delivery
scripts/runtime-auth-invalidation.test.mjs            RUNTIME-AUTH-01
scripts/chat-ui-isolation.test.mjs                    → mechanisms/runtime-event-stream
scripts/chat-multi-agent-isolation.test.mjs           AGENT_EXECUTION-01
scripts/chat-bubble-persistence.test.mjs              TECH-03
scripts/focus-context-view.test.mjs                   [focus_context·问题树视图回归]
scripts/conversation-history.test.mjs                 [conversation_message·历史候选前探与展开回归]
```
