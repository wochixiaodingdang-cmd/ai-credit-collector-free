# AI 额度工作台

当前版本 v0.7.0-beta.10（2026-12-14），本版修复与验证结果见 Skill 的 [变更记录](skills/ai-credit-collector/references/changes.md)。

这是本地运行的免费额度工作台和通用 Skill。首次连接时在 Ego 的平台官网完成登录，后续使用同一个有效浏览器会话。面板按北京时间记录每日领取结果。

[macOS 与 Windows 安装、豆包与 WorkBuddy 配置](docs/SETUP.md)

## 启动面板

完整分享 ZIP 可导入支持本地 Skills 和终端的 AI。导入后让 AI「安装并启动 AI 额度工作台」，或解压到固定目录，从 `assets/workbench` 手动启动。

- Windows x64 双击 `Start-Windows.cmd`，或者在 PowerShell 运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\start-windows.ps1`。
- macOS Apple 芯片或 Intel 芯片用户在终端运行 `/bin/bash ./start-macos.sh`。

分享包内置便携 Node.js。启动器在本机找不到 Ego Lite 时，会从官网下载并验证发布者，然后安装或打开安装向导。首次引导、系统确认和平台登录由用户本人完成。[Ego Lite 官方下载](https://lite.ego.app/)

启动器会打开 [本地工作台](http://127.0.0.1:4373/)。端口已被占用时，请使用 Windows 的 `-Port 4374` 或 Mac 的 `--port=4374`。只拿到源码时可自行准备 Node.js 22.16 以上和 Ego Lite，运行 `node panel/server.mjs`。

1. 点「核对今日额度」检查所选平台，或在单个平台卡片上核对。官网和客户端沿用各自的现有会话。卡片显示本轮结果和原因；官网明确要求登录或验证时，可从对应卡片打开处理。
2. 已在 Ego 的官网确认登录时，点「我已登录，返回工作台」；也可以在平台卡片点「我已登录」。面板分开记录会话状态和领取结果，领取入口待核对时仍保留已确认的登录状态。
3. 勾选平台后点「一键领取」，确认本轮读取及领取范围。
4. 领取或核对完成后，打开的工作台会自动更新账户状态和领取记录。Ego 的平台官网标签页会保留，下次在同一标签页加载官网核对当天状态。已核实的回执会保留，后续未核实的结果单独显示为最近复核。若同意保存到账区域截图，可打开相应凭证。分享包的记录保存在当前用户的应用数据目录。
5. 打开「余额与到期」，点「核对余额和有效期」。这里显示最近一次核对的可用余额、官方明细中的到期日及已核实的每日福利规则。余额快照只保存在本机。

面板配置了 10 个官网。MonkeyCode、WPS 灵犀、明镜 AI、Omnibiu 比优、商汤小浣熊和椒图按官方签到或领取入口操作。即梦、小云雀、百度秒哒和扣子回查登录奖励。各站的领取条件和回执见[官方规则与领取入口](skills/ai-credit-collector/references/platforms.md)。网页面板沿用 Ego 中的有效会话。

## 每日运行

运行 `node panel/daily.mjs plan` 查看本机支持的渠道。用 `node panel/daily.mjs run --ids=wps,xiaoyunque --approved` 运行用户选定的一批。定时执行使用已授权的名单和起止日期，可以由包内 `install-schedule.ps1`（注册每天一次的计划任务）、系统任务计划程序或本机助手自带的定时触发。工作台的「集中登录与验证」可一次打开明确需要处理的官网。[定时配置与验收](docs/SETUP.md#定时运行)

## 官方客户端

Windows 会用辅助功能参数启动需要的客户端。已运行的客户端不会被强制退出或重启。无法读取时先保存工作，由用户决定是否退出后再核对。若 WorkBuddy 是当前助手，请保留宿主会话。对本轮启动的客户端仅请求正常关窗，可能留在托盘。

首次运行或助手源码更新后，会用 macOS 命令行工具在工作台数据目录里构建 `WorkBuddy 领取助手.app`。两个客户端共用此助手。从已获辅助功能权限的助手（Codex、豆包等）启动工作台时，助手优先沿用该助手的授权。如果启动端无授权，助手也能使用自己的辅助功能授权。工作台会在标准应用目录寻找并验证客户端签名。未安装的客户端在卡片提供官方下载入口。网页截图选项适用于获得授权的网页回执。

## 插件清单与测试

- 通过 Codex 加载本插件目录，或按 [OpenAI 插件打包说明](https://developers.openai.com/plugins/build/plugins) 加入自己的本地 marketplace。根目录提供可移植清单及兼容清单。插件中包含 [AI 免费额度领取 Skill](skills/ai-credit-collector/SKILL.md)，面板服务按上面的命令单独启动。
- 运行 `node --test test/*.test.mjs` 验证本机请求、登录交接、定时批次、活动周期和防重复领取。测试使用模拟回执，真实客户端行为需在安装及登录后验收。
- 在 PowerShell 运行 `test/windows-reward.test.ps1` 验证两款 Windows 客户端的模拟领取逻辑。
- 在 macOS 上可用 `xcrun swiftc panel/native/workbuddy-matching.swift panel/native/client-profiles.swift test/workbuddy-matching-test.swift -o /tmp/workbuddy-matching-test && /tmp/workbuddy-matching-test` 测试构造的控件结构。

## v0.7.0-beta.10

基于 AI 额度工作台（作者 zhyxing）修改 · v0.7.0-beta.10 · 2026-12-14

默认优先 4373，遇到旧版工作台时自动尝试 4374。以启动器实际返回地址为准。显式指定端口时，服务版本不一致会报错。不要并行操作共用数据的两个版本。

[助手调用与示例](skills/ai-credit-collector/references/hosts.md)
