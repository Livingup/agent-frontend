# 空会话历史提示修复：执行与回归记录

## 范围与提交状态

- 用户授权原文：“好的，那么剩下的由你来修改吧。全权由你来修改。不用提交”。
- 工作目录：`G:\project\agent\agent-frontend`；分支 `master`；修改基线 `53c297ac36550043db651e7a6e2f1499b3d53d4b`。
- 本轮补齐已批准方案中核验附录 D1～D7 的实现缺口，不改后端接口、依赖版本、真实会话数据或无关交互业务。
- 所有应用、测试和本记录均为工作区未提交修改；未暂存、未 commit、未 push。
- 原设计与针对 `495bf19` 的只读核验保留为历史记录；当前实现和测试状态以本记录为准。

## 修复对应表

| 编号 | 本轮修改 | 验证方式 |
|---|---|---|
| D1 | 候选数从当前工作集与正在观察的 Query 页重新派生；实时合并后候选归零立即隐藏入口并继续原始游标，不等用户点击；提交状态本身不算存在历史的证据 | 实际 StrictMode Hook + 真实实时 Store 更新；最后一批提交的模型断言 |
| D2 | 请求、响应、展开、重试与让出回调同步读取当前选择、runtime、scope owner/revision、Coordinator 代数/屏障；同 tick A→B→A 使旧 session 失效；扫描状态与 sourceKey 绑定 | 实际 Hook 的切换、旧回调、迟到响应、同组件切 Scene、StrictMode 重放 |
| D3 | transport reset 覆盖 UI-only scope；clearAll 保留投影时按实际代数0失效；替换工作集确有持久化缺口时重置 latest/unknown；活跃 scope 清除后以新 revision 重建 | Store/Coordinator 自动化；实际 Hook 清除重建、原请求迟到失败 |
| D4 | 每条原始气泡必须通过 Scene、Agent、有效正数序号及严格递减 cursor 校验，再进行模型转换 | 实际 API + fetch mock，覆盖错 Scene、缺 Scene、错 Agent、非法页、不前进游标、Abort |
| D5 | Virtuoso 既有 Item div 标识真实消息 identity；按真实 DOM 捕获阅读锚点；等待新索引、实际 Header、原生 deviation 就绪后有限纠偏；新输入、scope/revision/generation 失效及卸载取消旧事务 | Electron 实际 React/Virtuoso DOM：本地展开、短列表前插、中间插入、输入取消、同 scope 重水合取消 |
| D6 | 缺 runtime 或来源未就绪不得显示欢迎；重试使用实际查询在途状态、同 tick 锁和当前来源校验；本地隐藏入口与远端检查错误可同时显示 | 模型/API 自动化与实际 Hook、空态 DOM |
| D7 | document hidden 同步取消在途 Query，恢复后沿未消费 cursor 续查；已成功候选保留；消费旧页后释放资源，退出 session 清理 | 实际 Hook 的 AbortSignal、隐藏/恢复、单页缓存与连续6页执行记录后第7页对话 |

## 实现细化（不改变已批准业务规则）

- 专用历史 Query 的 `gcTime` 使用 `0`，替代方案候选中的 `60000`：尚未揭示的页仍有 QueryObserver，即使 disabled 也不会被 GC；Observer 离开旧页后立即回收，避免在旧 effect cleanup 中强制删除后被旧 Observer 重建。
- `data-index` 是已安装 Virtuoso 4.18.6 的本地索引，不能加减 `firstItemIndex`。稳定 `components.Item` 在库原有 div 上写 `data-message-identity`，不增加新的占高层。
- 锚点事务等待库新列表/实际 Header DOM及零 deviation 就绪，最多8个仅等待帧；就绪后至多两次残差调整。用户输入或来源失效可取消，未就绪不会无限纠偏。
- 空态继续使用 `Header: undefined`；非空但无可展示历史时也不保留提示或占高包装层。未采用额外零高 Header shell。
- 架构记忆中的 `COMMUNICATION-02～05` 及既有长期规则不变；本轮没有新增或放宽需求约束，无需再修改架构记忆。

## 测试入口

```powershell
npm run typecheck
npm run build
node --test scripts/conversation-history.test.mjs
node scripts/conversation-history.browser.mjs
node --test scripts/conversation-history.test.mjs scripts/chat-ui-isolation.test.mjs scripts/chat-agent-cache-isolation.test.mjs scripts/chat-multi-agent-isolation.test.mjs scripts/chat-bubble-persistence.test.mjs scripts/chat-projection-regressions.test.mjs scripts/chat-execution-interaction-regressions.test.mjs scripts/runtime-auth-invalidation.test.mjs
```

新增浏览器测试使用已安装 Electron 和 Vite，不新增依赖。运行器创建独立临时 Electron app，使用离屏绘制、真实 animation frames 和独立 QueryClient；fixture mock 所有历史网络响应，测试服务禁止代理 REST 到实际 Runtime。退出后关闭 Electron/Vite 并删除临时 app。

## 实测结果

| 检查 | 结果 |
|---|---|
| TypeScript 类型检查 | 通过 |
| 生产构建 | 通过；保留现有 Browserslist 数据过期、较大 bundle 警告，不扩展升级依赖或拆包 |
| 历史专项 node 测试 | 11/11 通过 |
| 实际 Electron renderer Hook/DOM | 15/15，通过连续3轮独立运行 |
| 合并既有相关回归 | 82项，81通过、1项基线既有失败；不是全绿 |
| `git diff --check` | 通过 |

| DOM场景 | 稳定后测量 |
|---|---|
| 桌面空态，1024×768 | clientHeight=768，scrollHeight=768，额外滚动高度0 CSS px |
| 移动空态，390×844 | clientHeight=844，scrollHeight=844，额外滚动高度0 CSS px |
| 本地窗口展开 | 同一消息相对视口位置变化0 CSS px |
| 中间插入 | 同一消息相对视口位置变化-0.5 CSS px（绝对值≤2px） |
| 短列表前插 | 同一消息相对视口位置变化-0.5 CSS px（绝对值≤2px） |
| 真正超高空态内容 | 仍可滚动，未通过 overflow:hidden 遮蔽 |
| 用户新滚动／同scope重新水合 | 旧自定义锚点事务无后续 scrollTop 写入；未取消正对照确有补偿写入 |

测试等待以实际 animation frame 为准。初期隐藏窗口固定等待300ms未产生补偿帧的测量已排除，不作为最终结果；真实离屏绘制下验证并重复通过。取消测试区分自定义事务写入和 Virtuoso/浏览器自身布局调整，不用固定 scrollTop 断言混淆二者。

## 基线既有失败

- 测试：`scripts/chat-execution-interaction-regressions.test.mjs:232`。
- 断言：期望 pending interaction 为 `interaction-1`，实际为 `undefined`。
- 对照：将 `HEAD=53c297ac36550043db651e7a6e2f1499b3d53d4b` 用 `git archive` 解出至独立临时目录，共用现有 node_modules，只运行原有该测试文件；结果9/10，出现相同断言失败。没有切换或重置工作树。
- 本轮未修改该测试及对应无关交互业务；不以跳过断言或篡改预期的方式制造全绿。

## 证据与边界

- 本地日志位于根工作区 `.spread-ai/tmp/`：`history-renderer-final-1.log`、`history-renderer-final-2.log`、`history-renderer-final-3.log`、`history-full-regression-final.log`、`history-build-final.log`、`history-focused-tests.log`、`history-baseline-result.log`。日志是本次执行证据，不属于前端交付源码。
- 浏览器测试是实际 React、Hook 和 Virtuoso 布局，但使用隔离模拟数据；未替代用户真实运行实例的端到端验收。
- 保留原方案T01～T17作为执行参考，不声称每种字号、所有动态附件高度与所有实际会话均穷尽验证。
- 前端设计 Agent 对修改做了只读复核；运行、测量和回归结果由本轮执行获得，未误记为该 Agent 独立运行。
