# 每日一则 AI 新闻

[工作台订阅文件](daily.json) · [采集任务](../.github/workflows/daily-news.yml)

北京时间每天 08:17 计划运行，12:17、17:17 补采。当天已有选读时直接结束。实际启动时间取决于 GitHub Actions 排队情况。

采集器读取 WorkBuddy、阿里云百炼、腾讯云 CloudBase、OpenAI、Google 和 GitHub 的公开公告或 RSS，优先选择近期中文消息、额度与计费变动。仅在最近七个自然日内选取，按链接和标题去重，保留最近七期。没有新内容时沿用上期日期。摘要来自公告片段或分类提示，使用建议由规则生成，实际适用范围以官方原文为准。

使用 Node.js 24 运行 `node --test news/collect.test.mjs` 可离线测试。运行 `node news/collect.mjs` 可更新本地 JSON。脚本无需 AI 密钥或平台登录，不读取工作台账户、余额或领取记录。
