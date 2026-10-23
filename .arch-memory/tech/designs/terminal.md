# 终端 terminal · 技术设计

## 终端通道
- 方案：命令输出按 terminal_session_id 进入 TerminalPanel，不经过消息列表（依据 TERMINAL-01）。
- 方案：xterm 使用 terminalXtermPresentation 增量写入；chunk 按 id 去重，scrollback 上限 1000 行（依据 TECH-02、TECH-04）。
- 方案：大命令输出只展示 preview，完整内容经 artifact/cursor 接口读取（依据 TERMINAL-02）。
- 不变量：终端输出不得逐行创建 React 节点或写入全局状态大数组（依据 TECH-02）。
- 方案：attach 后终端历史按最近 1000 行、100000 字符回放。
