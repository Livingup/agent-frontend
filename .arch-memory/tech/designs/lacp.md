# LACP 接入 lacp · 技术设计

## 设置页
- 方案：注册中心地址与 API Key 为启用前置条件，任一为空时启用开关不可提交（依据 LACP-01）。
- 方案：设置保存成功后重新拉取 /api/lacp/settings 并刷新 /api/lacp/status。
- 方案：状态区每 3 秒轮询 /api/lacp/status，页面卸载后停止。
- 不变量：API Key 只经设置接口提交，不写入 YAML。

## 实例注册
- 方案：Chat 顶部只对未释放的 Agent 实例显示 LACP 注册开关；切换调用 per-instance 接口并刷新该实例状态（依据 LACP-02）。
- 方案：注册状态为 registering 时开关不可重复提交。
