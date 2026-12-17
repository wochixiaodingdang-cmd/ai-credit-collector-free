---
name: ai-credit-collector
description: 安装和启动本机 AI 额度工作台，领取或核对免费每日权益、余额和到期情况。适用于 Ego 网页、macOS 客户端、Windows x64 客户端及经授权的定时领取。
---

# AI 免费额度领取

基于 AI 额度工作台（作者 zhyxing）修改 · v0.7.0-beta.11 · 2026-12-17

Windows 本地助手优先参考 [跨助手调用](references/hosts.md)，可用完整工作台目录内的 assistant.ps1。默认优先 4373，遇到旧版工作台时自动尝试 4374。以启动器实际返回地址为准。显式指定端口时，服务版本不一致会报错。不要并行操作共用数据的两个版本。

先确定本次涉及的平台和操作。只有用户授权读取这些官方页面上的登录、资格、领取和结果状态时，才执行检查或领取。截图需要范围明确的同意，画面限成功提示或对应入账行。验证码、扫码、实名认证和重新登录由用户在平台官网或官方客户端完成。

用户把解压目录交给你时，先读 [QUICKSTART.md](QUICKSTART.md) 了解面向用户的三步流程，再按 [AI 执行手册](references/assistant-guide.md) 执行：预检字段含义、授权点、`status` 判定表、故障处置顺序和回执模板都在那里。本包不假设宿主是哪一个助手，豆包、WorkBuddy、Codex、DeepSeek Harness 等只要能在同一台电脑执行本地命令即可。

## 安装与启动

1. 用户请求安装或启动时，从当前 `SKILL.md` 旁的 `assets/workbench` 找到 `panel/server.mjs`。从项目内 `.agents/skills`、`.dsh/skills` 或 `skills` 发现本 Skill 时，用用户打开的工作台项目根目录。仅导入轻量 Skill 时，取用户提供的本机解压目录中的 `assets/workbench`。以含 `panel/server.mjs` 和 `vendor/node/manifest.json` 的目录作为完整包工作目录。
2. 使用同一台电脑上的 AI 本地任务和终端。Windows x64 先运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\start-windows.ps1 -Check`，报告 Node、Ego、交互桌面和两个客户端的状态。得到安装或启动授权后，去掉 `-Check` 运行同一命令。macOS 运行 `/bin/bash ./start-macos.sh`。启动器复用已有 Ego CLI，必要时从官网下载并校验发布者。Node.js 由分享包提供。用户完成官方安装提示和首次引导后，可再次运行同一命令。
3. 报告启动器返回的本地地址。默认端口冲突时可在 Windows 加 `-Port 4374`，在 macOS 加 `--port=4374`，CLI 和定时命令使用相同的 `--port=4374`。请求仅为检查依赖时，可加 Windows 的 `-Check` 或 Mac 的 `--check`。
4. AI 宿主拦截命令时，说明用途并使用宿主对当次命令的审批。用户也可在同一 Windows 用户桌面双击 `Start-Windows.cmd`。从非交互会话或云端运行时，请切换到本地任务。用户只要安装时，到面板可打开为止。领取、余额读取和定时分别按下面的授权范围运行。

CLI 示例中的 `node` 可换成包内实际路径。Windows 用 `.\vendor\node\win-x64\node.exe`，macOS 使用与机器架构匹配的 `./vendor/node/darwin-arm64/node` 或 `./vendor/node/darwin-x64/node`。用安装器启动面板并保持运行后再执行 CLI。

## 网页流程

从包含 `panel/server.mjs` 的完整工作台目录执行命令，默认地址为 `http://127.0.0.1:4373/`。如果只导入了 Skill，先使用用户指定的完整安装目录。面板可以完成平台勾选、官网登录交接、检查、批量领取和查看结果。若宿主能使用同一台电脑的终端，可通过 CLI 操作。仅能聊天的宿主可以提供步骤，由用户运行命令。

1. 运行 `node panel/cli.mjs state` 核对本机状态并取得平台 ID。网页批量领取按所选 ID 运行。
2. 连接时用 `node panel/cli.mjs connect <平台ID...> --approved`。Ego 交给用户后，等待对方确认完成登录再运行 `node panel/cli.mjs resume --approved`。已有有效会话时可以直接检查。领取或核对后保留 Ego 中的平台官网标签页，下一次在同一标签页重新加载官网。
3. 经授权运行 `node panel/cli.mjs check <平台ID...> --approved` 或 `node panel/cli.mjs claim <平台ID...> --approved`。只在用户同时授权保存本次到账局部图时加 `--screenshots`。结果保存在当前系统用户的工作台数据目录，记录按北京时间分日。
4. 报告每站到账、已领、待验证和无法核对的状态。已核实的当日回执继续保留，最新的未核实结果单独显示为最近复核。沿用已有今日记录时注明来源。对不明确的结果先读官方明细。通过 [站点与回执参考](references/platforms.md) 了解入口和验收方式。

## 余额和有效期

用户确认本轮平台、余额和到期日期读取范围后，点击「核对余额和有效期」或运行 `node panel/cli.mjs balance <平台ID...> --approved`。该操作仅打开所选官网或已支持的官方客户端的账户明细，读取可用余额、到期日期和必要的登录或验证提示。最新快照保存在本机数据目录的 `records.json`，无需截图。优先使用官方总额，其次使用完整且互不重叠的余额分项，或者经核对的同日最新流水余额。仅能确认某笔即将到期的剩余积分时，显示已核实的最低余额。每日福利规则、官方到期日期和核对余额分别展示，并保留各平台原单位。定时领取授权只覆盖领取流程。

## 整批运行与定时

先运行 `node panel/daily.mjs plan` 查看本机可用的平台 ID 和运行方式。用户批准具体平台后，用 `node panel/daily.mjs run --ids=<逗号分隔的平台ID> --approved` 并等到结束。只有全量获批时才省略 `--ids`。命令会启动或复用本机面板，逐平台返回结果。截图关闭。

在首页「每日自动领取」旁打开「自动领取设置」，选择平台和开始日期。选择「指定结束日期」时包含结束当天，首次默认 7 天。选择「长期有效」并点「确认长期授权」后，一直有效到手动关闭或修改。 保存授权不会立即领取，也不会创建或更改系统定时任务。已有定时任务无需重装。运行时间仍由系统或本机助手管理。换账号后请重新确认授权范围。 助手仅在用户明确要求长期授权时，才可将固定期限命令中的 `--through=YYYY-MM-DD` 替换为 `--unlimited`，同时保留 `--from`、`--ids` 和 `--approved`。两种期限参数互斥。

固定期限也可以用 `node panel/daily.mjs authorize --ids=<ID...> --from=<起> --through=<止> --approved` 把授权范围写入本机，再用可在这台电脑执行命令的调度器运行 `node panel/daily.mjs scheduled`。Windows 可直接用包内脚本：`powershell -NoProfile -ExecutionPolicy Bypass -File .\install-schedule.ps1 -Time 09:30` 注册每天一次的交互会话任务（动作是 `run-daily.ps1`：确保面板与 Ego 就绪后执行 `scheduled`，日志写数据目录的 `scheduled.log`，支持 `-Uninstall`）；没有 `authorize` 时 `scheduled` 会输出 `outside-approved-dates` 且不访问任何平台。读取 [定时配置与验收](references/schedule.md) 获取命令、日期限制和故障处理。定时运行不接管用户正在处理的网页登录。登录、验证和辅助功能权限集中反馈。

## 官方桌面端

WorkBuddy 和网易有道龙虾沿用各自官方客户端登录。macOS 通过共用助手和辅助功能授权使用。Windows 使用工作台内置 UI Automation，AI 通过本机终端调用工作台，工作台只驱动这两个通过签名验证的客户端。让三者在同一用户已解锁的桌面以普通权限运行。客户端 ID 为 `workbuddy` 和 `lobsterai`。

Windows 会用辅助功能参数启动需要的客户端。已运行的客户端不会被强制退出或重启。无法读取时先保存工作，由用户决定是否退出后再核对。若 WorkBuddy 是当前助手，请保留宿主会话。对本轮启动的客户端仅请求正常关窗，可能留在托盘。 先核对，再按授权领取。详情见 [Windows 桌面端](references/desktop-windows.md)。

未安装或签名无法匹配时，报告相应状态。需要人工核对并且本轮获准保存结果时，用 `node panel/cli.mjs desktop <平台ID> --status=claimed --amount=<官方确认金额> --approved` 登记。可用状态包括 `claimed`、`already`、`login`、`verify`、`unknown`。金额未确认时省略参数。

## 版本与变更

本版修复重复提交、回执误判、旧版端口冲突与强制重启。详见 [变更记录](references/changes.md)。
