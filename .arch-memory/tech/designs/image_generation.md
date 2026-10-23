# 图片生成 image_generation · 技术设计

## 图片设置
- 方案：图片生成设置作为 Tools 页的独立 Tab，内部分为 runtime、providers、models、policies 四个子页。
- 方案：新建图片接入的 API 格式只提供 openai_images_generations 与 openai_responses；已有 codex_responses 接入可展示并作为候选（依据 IMAGE_GENERATION-01）。
- 方案：图片生成候选只从图片设置接入项中选择，普通 LLM 接入项不得进入候选（依据 IMAGE_GENERATION-02）。
- 方案：不支持输入模态的候选统一使用 skip_candidate，前端不提供其它策略选项。
- 不变量：图片设置使用 /api/image-generation/* 接口，不复用普通 /api/llm-registry/* 写入口。
