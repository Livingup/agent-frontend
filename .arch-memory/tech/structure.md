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
src/features/chat/api/taskNoteApi.ts                  [task_note]
src/features/chat/hooks/useTaskNoteQuery.ts           [task_note]
src/features/chat/model/taskNote*.ts                  [task_note]
src/features/chat/components/TaskNote/**             [task_note]
src/features/context-compression/**                  [task_note]
scripts/task-note-view.test.mjs                      [task_note]
src/features/chat/runtime/chatEventCoordinator.ts     [公共]
src/features/chat/components/TimelinePane.tsx         [公共]
package.json                                        [公共]
```

## 节点标注
```text
src/shared/runtime/RuntimeAuthGate.tsx                RUNTIME-AUTH-01
src/features/chat/api/agentRuntimeApi.ts              [runtime-auth·心跳与通信流失效信号适配]
src/features/chat/runtime/chatEventCoordinator.ts     TASK_NOTE-01 TASK_NOTE-03 [task_note·Note 缓存失效]
src/features/chat/components/ChatPage.tsx             TASK_NOTE-03
src/features/chat/components/TimelinePane.tsx         [task_note·Task Note Tab 容器]
src/features/chat/hooks/useTaskNoteQuery.ts           TASK_NOTE-02 TASK_NOTE-05
src/features/chat/api/taskNoteApi.ts                  TASK_NOTE-04
src/features/chat/model/taskNoteArtifacts.ts          TASK_NOTE-06
src/features/chat/components/TaskNote/TaskNoteMissionSection.tsx TASK_NOTE-07
src/features/context-compression/contextCompressionApi.ts TASK_NOTE-08
```
