# 云用户配置 cloud_user_config

## 需求约束
- CLOUD_USER_CONFIG-01 数据库密码、对象存储 AccessKey 与 Secret 留空保存时必须保留已保存值；页面不得回显已保存密钥，仅限显示是否已配置。
- CLOUD_USER_CONFIG-02 数据库配置保存后必须提示重启 Runtime 才能生效；桌面端必须通过桌面壳重启能力执行，Web 端仅限提示。
