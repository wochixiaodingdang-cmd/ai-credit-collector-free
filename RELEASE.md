# 发布信息 / RELEASE

| 项 | 值 |
| --- | --- |
| 项目 | AI 额度工作台（ai-credit-collector） |
| 版本 | 见下「当前发布」 |
| 作者 | zhyxing |
| 联系 | https://github.com/wochixiaodingdang-cmd |
| 许可 | [LICENSE](LICENSE) — 保留署名 · 禁止商用转售 |

## 当前发布

[**下载完整安装包（Windows x64 / macOS）**](https://github.com/wochixiaodingdang-cmd/ai-credit-collector-free/releases/download/v0.7.0-beta.10/ai-credit-collector-full-v0.7.0-beta.10.zip)　·　[轻量 Skill（需配合完整包）](https://github.com/wochixiaodingdang-cmd/ai-credit-collector-free/releases/download/v0.7.0-beta.10/ai-credit-collector-skill-v0.7.0-beta.10.zip)

## v0.7.0-beta.10 · 2026-12-14

基于 AI 额度工作台（作者 zhyxing）修改。本次更新针对 Windows 定时领取。

- 修复开机后首次运行可能一直停在准备阶段的问题。工作台未打开时，定时任务会临时启动本机服务，任务结束时释放它。已经打开的同版本工作台会继续运行。
- PowerShell 按批次显示正在处理的平台。等待超过 30 秒时显示已用时间。结束时列出各平台状态和已确认的数量，保留 10 秒后自动关闭。
- 新增本机文字报告 `最近一次自动领取.txt`，默认保存在 `%LOCALAPPDATA%\AI Credit Collector`。每次定时运行更新该文件，历史日志仍在 `scheduled.log`。需要核对后续变化时，请查看工作台的「领取记录」。
- 定时任务找不到 Ego Lite 时会提示先手动完成安装，避免停在安装向导。保留既有授权范围、日期、历史记录和同日防重复机制。
- 新增 Windows 冷启动、释放端口及当日重复触发的回归测试。Windows 下 56 项 Node 测试及两组客户端模拟回执通过。macOS 本次未实机验证。

### 已在使用定时任务

等当前任务结束，保存工作后关闭旧版工作台服务。若不确定旧服务是否还在运行，可在下次重启后再启动新版。将完整包解压到原安装目录，确保原任务指向的 `assets\workbench\run-daily.ps1` 已更新，避免多套一层文件夹。默认数据保留在用户目录中，无需重新授权。

如果解压到新位置，请在 Windows 任务计划程序中将原任务的脚本路径和「起始于」目录改为新路径，保留原来的时间和端口。不要另建重复任务。

### 首次安装

完整解压 `ai-credit-collector-full-v0.7.0-beta.10.zip`。Windows 用户双击 `assets\workbench\Start-Windows.cmd`，按提示完成 Ego Lite 安装和平台登录。建议先选一个平台核对。轻量 Skill 和 GitHub 自动生成的源码包均不含完整运行环境。下载后可用 `SHA256SUMS.txt` 校验。

任务正常退出只表示程序执行完毕。实际到账请以各平台当日回执为准。反馈问题时请勿公开账号、授权文件或原始日志。

源码公开，个人免费使用，禁止商用。请保留原作者署名并遵守 LICENSE 和 NOTICE。

[完整变更记录](references/changes.md)
