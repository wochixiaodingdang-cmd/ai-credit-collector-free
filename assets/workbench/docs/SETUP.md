# 安装和配置

## 系统能力

| 能力 | macOS | Windows |
| --- | --- | --- |
| 本机面板、CLI、额度记录 | 已在 macOS 实机运行 | 已验证完整包解压、便携 Node.js、启动器预检与整批领取流程 |
| Ego 官方网页签到和发放核对 | 已实测 | 已实测：MonkeyCode、椒图、WPS、明镜、Omnibiu、小浣熊、即梦、小云雀、秒哒均已核对通过 |
| WorkBuddy、网易有道龙虾 | 使用 macOS 辅助功能，支持领取和回执核对 | Windows x64 已实测：自动拉起客户端（带无障碍参数）、读取回执、跑完关闭。两者都能读到「今日已领取」 |

完整分享包内置 Node.js 24.24.0 便携运行时与许可证，包含 Windows x64、Mac Apple 芯片和 Intel 三种构建。[Node.js 官方发布说明](https://nodejs.org/en/blog/release/v24.24.0)

Ego Lite 按其许可条款由启动器从官网下载并校验发布者。Windows 会启动官方安装向导。macOS 会安装到当前用户的应用目录。用户本人完成系统确认和首次引导。[Ego Lite 使用条款](https://lite.ego.app/terms) · [Ego 官方 Windows 指南](https://lite.ego.app/document/en/docs/windows/quick-start)

## 启动和连接

1. 导入完整分享 ZIP，或解压后进入包含 `panel/server.mjs` 的 `assets/workbench`。
2. Windows 双击 `Start-Windows.cmd`，或运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\start-windows.ps1`。Mac 运行 `/bin/bash ./start-macos.sh`。启动器会打开面板。首次启动器报告等待 Ego 引导时，完成后重运行启动器即可。

3. 打开 [本机工作台](http://127.0.0.1:4373/)，先连一个官网。由用户在 Ego 官方页面完成登录，再回到面板点「我已登录，返回工作台」。
4. 先点「核对今日额度」做只读验证。需要领取时再点「一键领取」。可领取按钮、验证码和当天回执分别处理。

如需核对依赖，可执行 Windows 的 `-Check` 或 Mac 的 `--check`。默认面板地址为 `http://127.0.0.1:4373/`。与旧面板端口冲突时，Windows 用 `-Port 4374`，Mac 用 `--port=4374`，各 CLI 也加 `--port=4374`。

分享包的数据目录在 Windows 为 `%LOCALAPPDATA%\AI Credit Collector`，在 macOS 为 `~/Library/Application Support/AI Credit Collector`。Ego 的网站会话和客户端登录保存在各自的官方应用里。

## 配置要跑的平台

`plan` 只打印本机支持的渠道。以下命令演示选择 WPS 和小云雀。装好后先用启动器开启面板。Windows 可将 `node` 换成 `.\vendor\node\win-x64\node.exe`。在 macOS 可改用 `./vendor/node/darwin-arm64/node` 或 `./vendor/node/darwin-x64/node`。

```sh
node panel/daily.mjs plan
node panel/daily.mjs plan --ids=wps,xiaoyunque
node panel/cli.mjs check wps xiaoyunque --approved
node panel/cli.mjs balance wps xiaoyunque --approved
node panel/daily.mjs run --ids=wps,xiaoyunque --approved
node panel/daily.mjs authorize --ids=wps,xiaoyunque --from=YYYY-MM-DD --through=YYYY-MM-DD --approved
node panel/daily.mjs status
```

`run` 执行一轮。它会在明确的入口完成签到，或检查自动发放。只有获准后才加 `--approved`。`authorize` 按起止日写入本机授权文件，它不会创建系统任务或领取积分。`node panel/daily.mjs scheduled` 从授权文件读取名单，到期退出，同一北京时间自然日只给定时执行保留一次运行资格。

`balance` 需要本轮授权，使用同一登录会话读取所选平台的可用余额和到期明细。面板按原单位展示最近核对时间，并为已核实的每日福利规则保留官方链接。

## 给豆包或其他能执行本机命令的助手配置

导入完整分享 ZIP，或者解压到固定目录后把目录交给助手。可直接用下面这句话开始。

> 使用 ai-credit-collector Skill，在这台电脑上先运行 Windows 权限预检，然后安装并启动工作台。遇到单次终端授权、Ego 首次引导或客户端登录时交给我。装完后先核对 WorkBuddy 和网易有道龙虾的今日礼包，等我确认再领取。

| 助手 | 配置入口 |
| --- | --- |
| 豆包（电脑版，可操作「本地电脑」） | 在对话里打开解压目录或直接给出绝对路径，并说明允许在该目录执行本地命令。先读 `SKILL.md` 和 `references/assistant-guide.md`：前者是能力边界与命令，后者是执行手册（预检字段、授权点、状态判定、故障顺序）。首次会依次请求终端命令确认、Ego Lite 安装器和平台登录，由用户本人点允许。只有附件聊天能力、不能执行命令的版本，请用户按根目录 `QUICKSTART.md` 双击 `Start-Windows.cmd`。 |
| WorkBuddy | 用「这台电脑」运行本地任务，工作空间选解压后的 `assets/workbench`。可在「技能 → 添加技能 → 上传技能」试传完整分享 ZIP。遇到体积限制时，导入轻量 Skill ZIP，再打开同一完整包目录。在默认权限下确认本次终端命令。[技能导入](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Skills-Market) · [默认权限](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Permission-Modes) |
| Codex | 解压完整分享 ZIP，以 `assets/workbench` 打开项目，再让 Codex 使用其中的 Skill 和启动脚本。这个目录也可以加载为 Codex 插件。 |
| DeepSeek Harness | 如果你说的 Harness 是 DeepSeek Harness，用它的本地 Windows 会话打开解压后的 `assets/workbench`。包内已在该目录的 `.agents/skills/ai-credit-collector` 提供项目 Skill，可在新会话调用。若宿主因沙箱限制而提示确认，批准本次指定的运行命令即可。[Skill 发现目录](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/skills.md#local-discovery-priority) · [Windows PowerShell 沙箱](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/shell/pwsh-sandbox/README.md) |

首次启动成功后，WorkBuddy 和网易有道龙虾应由用户从官方渠道安装并登录。Windows 在同一个已登录的 Windows 桌面上先通过平台卡片核对，再领取并观察官方回执。工作台发现客户端没开会自己拉起（冷启动约 55 秒），读完状态后只关掉「本轮由它拉起的」客户端，用户自己开着的不受影响。领取路径与排障见 Skill 的 `references/desktop-windows.md`。客户端余额与到期仍待接入。网页版余额处理沿用原有流程。[WorkBuddy Windows 安装](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Installation-Win-Guide) · [网易有道龙虾官方发布](https://github.com/netease-youdao/LobsterAI/releases/latest)

### Windows 的客户端操作权限

如果 WorkBuddy 已在运行且工作台提示无法读取界面，请从系统托盘完全退出 WorkBuddy，再从工作台执行「核对」。工作台会用辅助功能参数启动签名有效的客户端，并读取头像区域的每日积分横幅。

AI 宿主需要读取工作台目录并运行本机终端命令。工作台使用 Windows UI Automation 驱动通过签名验证的 WorkBuddy 和网易有道龙虾，不需要 AI 宿主提供点击屏幕的能力。工作台和两款客户端在同一用户已解锁的 Windows 桌面以普通权限运行。用户在官方客户端完成登录。系统确认和 AI 宿主的命令审批由本人处理。[Windows UI Automation 权限说明](https://learn.microsoft.com/en-us/windows/security/threat-protection/security-policy-settings/user-account-control-allow-uiaccess-applications-to-prompt-for-elevation-without-using-the-secure-desktop)

在 `assets/workbench` 运行只读预检。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start-windows.ps1 -Check
```

- `node` 报告便携版本，`egoAvailable` 报告 Ego CLI 是否已就绪。为 `false` 时，以正常模式启动会进入官方安装流程。
- `desktop.status=available` 表示已初始化 UI Automation。若为 `permission` 或 `unknown`，先确认执行点是当前用户的本机交互桌面。AI 的宿主限制会影响这一项，可在 Windows 普通 PowerShell 中复核。
- `clients.workbuddy` 和 `clients.lobsterai` 只核对安装路径和官方签名。`available` 表示识别到安装，是否登录及是否到账由后续「核对」和官方回执判断。

如果 AI 宿主限制启动子进程或访问本机面板，可以双击 `Start-Windows.cmd`，在打开的工作台中操作。首次验收对两个平台分别记录今日已领或可领，领取后核对官方回执。若先前当日已领，此轮可以验证回执读取，实际点击领取可留到下一次有资格时测试。

## 定时运行

先通过 `authorize` 完成授权配置，再任选一个调度来源执行 `node panel/daily.mjs scheduled`。如果电脑的系统时区不是北京时间，在设置时间前换算成当地时间；授权日期和回执仍按北京时间计算。保留已登录的桌面会话和 Ego 浏览器。

- **包内脚本（推荐）**。在工作台目录运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\install-schedule.ps1 -Time 09:30`。它注册以当前用户交互会话运行的计划任务，动作是 `run-daily.ps1`：先确保面板和 Ego 就绪，再执行 `daily.mjs scheduled`，输出追加到数据目录的 `scheduled.log`。任务开启「错过就在可用时补跑」。换时间用同一命令带新 `-Time`，删除加 `-Uninstall`。
- **Windows 任务计划程序（手工）**。新建任务，选择「只在用户登录时运行」。先运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\start-windows.ps1 -NoOpen`，再用包内 `node.exe` 的绝对路径执行 `panel/daily.mjs scheduled`。两步的工作目录都填解压后的工作台目录。任务与 Ego 使用同一个 Windows 用户会话。[Microsoft 任务计划程序](https://learn.microsoft.com/en-us/windows/win32/taskschd/what-s-new-in-task-scheduler)
- **助手自带的定时**。任何能在本机执行命令的助手（豆包、WorkBuddy、Codex 等）都可以用它自己的定时/自动化功能，按上一条的两步命令配置；工作目录、用户会话和 `--port` 必须与手动运行一致。

使用 `node panel/daily.mjs status` 查看记录。连续自然日的实测需要同时看到定时实际触发和官方回执。Windows 首次验收建议先用一个只读站点核对，然后测试一次明确的免费签到、重启后复用会话和隔日定时。在 macOS 测试 WorkBuddy 和网易有道龙虾时分别记录可访问性、登录和回执情况。

## v0.7.0-beta.9

基于 AI 额度工作台（作者 zhyxing）修改 · v0.7.0-beta.9 · 2026-12-13

默认优先 4373，遇到旧版工作台时自动尝试 4374。以启动器实际返回地址为准。显式指定端口时，服务版本不一致会报错。不要并行操作共用数据的两个版本。

[助手调用与示例](../skills/ai-credit-collector/references/hosts.md)
