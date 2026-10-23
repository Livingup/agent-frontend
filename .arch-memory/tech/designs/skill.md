# Skill 资产 skill · 技术设计

## Skill 管理
- 方案：Skill 列表按分组展示；分组为空时写入 default（依据 SKILL-01）。
- 方案：Skill 根目录在设置中保存，空值不得提交（依据 SKILL-02）。
- 方案：SKILL.md 内容在抽屉中只读展示，不提供编辑入口（依据 SKILL-03）。
- 不变量：Skill 列表、内容与分组写入复用 studioApi。
