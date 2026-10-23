# 云用户配置 cloud_user_config · 技术设计

## 系统设置
- 方案：系统信息与 Runtime 配置快照只读展示；PostgreSQL 与对象存储配置可编辑。
- 方案：数据库密码、对象存储 AccessKey 与 Secret 使用空值表示保留已保存值，页面只显示是否已配置（依据 CLOUD_USER_CONFIG-01）。
- 方案：数据库配置保存成功后显示 restart_required；桌面端通过 preload 的桌面重启能力执行，Web 端只显示重启提示（依据 CLOUD_USER_CONFIG-02）。
- 不变量：设置查询响应不得把已保存密钥写入表单值。
- 方案：设置读写复用 settingsApi；该文件同时聚合 LLM、Skill、网络工具与图片生成设置接口。
