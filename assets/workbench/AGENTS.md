# AI 额度工作台

这是本机工作台。豆包、WorkBuddy、Codex、DeepSeek Harness 等助手可以阅读同一份 [Skill](skills/ai-credit-collector/SKILL.md)，并通过本项目的 Node.js 命令配置和操作。加载 Skill 的目录和解压后的工作台目录可能不同。所有命令都从包含 `panel/server.mjs` 的工作台目录执行。接手本包的助手先读 Skill 的 `references/assistant-guide.md`（预检字段、授权点、状态判定、故障顺序）。

- 先运行 `node panel/daily.mjs plan`。它只列出当前系统可用的渠道 ID、入口类型和操作方式。
- 完整分享包按 Skill 的安装步骤使用对应系统的启动器。源码模式可用 `node panel/server.mjs`。默认网页入口为 `http://127.0.0.1:4373/`，批次和定时结果可用 `node panel/daily.mjs status` 查询。
- 只在用户确认本轮范围后执行 `check`、`claim` 或 `run --approved`。定时任务使用独立获批的名单和日期，通过 `scheduled` 执行。
- 用户在自己正在使用的 Ego 或官方客户端完成登录和验证码。沿用原有官方会话。只报告当日回执、已领状态或明确的阻塞原因。
- 余额和到期日使用独立的 `balance` 操作和本轮授权。只读取选中平台的可用余额、积分到期明细及相关登录提示。工作台显示最新本地快照。
- Windows 会用辅助功能参数启动需要的客户端。已运行的客户端不会被强制退出或重启。无法读取时先保存工作，由用户决定是否退出后再核对。若 WorkBuddy 是当前助手，请保留宿主会话。对本轮启动的客户端仅请求正常关窗，可能留在托盘。
- 日常输出使用工作台状态和最小必要回执。登录凭证、浏览器资料和 `local-data/` 均留在用户本机。截取成功凭证需要用户另行授权。

[macOS、Windows 和助手配置](docs/SETUP.md)

## v0.7.0-beta.10

基于 AI 额度工作台（作者 zhyxing）修改 · v0.7.0-beta.10 · 2026-12-14

默认优先 4373，遇到旧版工作台时自动尝试 4374。以启动器实际返回地址为准。显式指定端口时，服务版本不一致会报错。不要并行操作共用数据的两个版本。

[助手调用与示例](skills/ai-credit-collector/references/hosts.md)
