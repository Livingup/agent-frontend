# 项目结构地图

## 域映射
```text
src/shared/runtime/**                               [runtime-auth]
src/shared/api/runtimeAccess.ts                      [runtime-auth]
src/shared/api/runtimeAuthInvalidation.ts             [runtime-auth]
src/shared/api/httpClient.ts                         [公共]
src/shared/api/httpError.ts                          [公共]
src/shared/api/sseClient.ts                          [公共]
src/shared/api/queryClient.ts                        [公共]
src/features/chat/api/agentRuntimeApi.ts              [公共]
scripts/runtime-auth-invalidation.test.mjs            [runtime-auth]
src/features/chat/api/focusContextApi.ts              [focus_context]
src/features/chat/hooks/useFocusContextQuery.ts       [focus_context]
src/features/chat/model/focusProblemView.ts           [focus_context]
src/features/chat/components/FocusContext/**         [focus_context]
src/features/context-compression/**                  [focus_context]
scripts/focus-context-view.test.mjs                  [focus_context]
src/features/chat/model/inspectorUiStore.ts           [公共]
src/features/chat/runtime/chatEventCoordinator.ts     [公共]
src/features/chat/components/TimelinePane.tsx         [公共]
src/features/chat/api/conversationHistoryApi.ts       [communication]
src/features/chat/hooks/useConversationHistory.ts     [communication]
src/features/chat/hooks/useAgentUiProjection.ts       [communication]
src/features/chat/model/conversationHistory.ts        [communication]
src/features/chat/model/conversationProjection.ts     [communication]
src/features/chat/model/conversationUiStore.ts        [communication]
src/features/chat/model/agentUiProjection.ts          [communication]
src/features/chat/model/messageListHydration.ts       [communication]
src/features/chat/components/MessageList.tsx          [communication]
src/features/chat/runtime/chatEventRouter.ts          [公共]
src/features/chat/runtime/runtimeConfig.ts            [公共]
scripts/conversation-history.test.mjs                [communication]
scripts/chat-ui-isolation.test.mjs                   [communication]
package.json                                        [公共]
```

## 节点标注
```text
src/shared/runtime/RuntimeAuthGate.tsx                RUNTIME-AUTH-01
src/features/chat/api/agentRuntimeApi.ts              [runtime-auth·心跳与通信流失效信号适配]
src/features/chat/runtime/chatEventCoordinator.ts     FOCUS_CONTEXT-01 FOCUS_CONTEXT-03 [focus_context·问题列表缓存失效] [communication·原始历史来源与恢复代数入口]
src/features/chat/components/MessageList.tsx          COMMUNICATION-03
src/features/chat/model/conversationUiStore.ts        COMMUNICATION-04
src/features/chat/components/ChatPage.tsx             FOCUS_CONTEXT-03
src/features/chat/components/TimelinePane.tsx         [focus_context·问题列表 Tab 容器]
src/features/chat/hooks/useFocusContextQuery.ts       FOCUS_CONTEXT-02 FOCUS_CONTEXT-05
src/features/chat/api/focusContextApi.ts              FOCUS_CONTEXT-04
src/features/context-compression/contextCompressionApi.ts FOCUS_CONTEXT-06
```
