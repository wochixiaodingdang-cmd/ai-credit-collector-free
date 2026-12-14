# 快速上手 · Windows

基于 AI 额度工作台（作者 zhyxing）修改 · v0.7.0-beta.10 · 2026-12-14

[豆包、WorkBuddy、DeepSeek Harness 共用入口](references/hosts.md)

默认优先 4373，遇到旧版工作台时自动尝试 4374。以启动器实际返回地址为准。显式指定端口时，服务版本不一致会报错。不要并行操作共用数据的两个版本。

这份包是「AI 额度工作台」的完整安装分享包。解压后交给豆包（或任何能在这台电脑上执行本地命令的助手），它就能完成：
装好工作台 → 打开你已登录的官网/客户端 → 核对今天能不能领 → 领取 → 报告结果。

不需要你会命令行；但需要你本人在三处点一下：终端授权、Ego 首次安装、平台登录。

---

## 0. 先确认三件事

| 条件 | 说明 |
| --- | --- |
| Windows 10/11 **64 位** | 包内自带 Node.js，不需要另外装 |
| 可执行本地命令的桌面助手 | 豆包、WorkBuddy、DeepSeek Harness 等，以下用豆包举例 |
| 电脑**已登录、桌面没锁** | WorkBuddy / 龙虾要靠 UI Automation 读界面，锁屏或远程断开会读不到 |

不需要管理员权限。数据只写在本机 `%LOCALAPPDATA%\AI Credit Collector`。

---

## 1. 解压到一个固定目录

建议放在一个长期不动的路径，例如：

```
D:\Tools\ai-credit-collector
```

- 路径里有中文、空格都可以（命令都加了引号），但**不要**放在 OneDrive / 坚果云等会自动同步的目录，同步锁会打断启动。
- 解压后目录里应该能看到 `SKILL.md`、`README.md`、`assets\workbench\start-windows.ps1`。

---

## 2. 把目录和一句话交给豆包

在豆包里选择「本地电脑」，然后发这段话（把路径换成你自己的）：

> 这是 ai-credit-collector 的完整分享包，已解压在 `D:\Tools\ai-credit-collector`。
> 请先读 `SKILL.md` 和 `references\assistant-guide.md`，然后：
> 1）在 `assets\workbench` 里运行 `start-windows.ps1 -Check`，把结果告诉我；
> 2）启动工作台并把面板地址发给我；
> 3）等我登录完，再核对今天各平台的领取状态。
> 只做核对和领取，不要动我其他文件，也不要点任何「去邀约 / 邀请好友 / 付费」入口。

豆包会做这些事，你只需要配合：

1. **终端授权**：豆包要跑命令时，会弹出确认，点允许（只批准它说明的那一条）。
2. **Ego Lite 首次安装**：工作台发现没有 Ego 浏览器时，会从官网下载并校验签名后安装。装完会有一次首次引导窗口，按提示点完即可，然后再让豆包重跑一次。
3. **平台登录**：面板里每个平台卡片都能「登录交接」——它会把官网页面打开交给你，你自己扫码/输密码，登录完告诉豆包继续。
4. **客户端登录**：WorkBuddy、网易有道龙虾如果没装，去官网装好并登录；工作台会自己拉起它们，不需要你手动开。

启动成功后你会拿到面板地址，默认是 `http://127.0.0.1:4373/`。也可以随时双击 `assets\workbench\Start-Windows.cmd` 手动打开。

---

## 3. 每天怎么领

三种方式，任选一种，效果一样：

**A. 点面板（最直观）**
打开启动器返回的面板地址，勾选平台，先核对，再按需领取。

**B. 跟豆包说（最省事）**

> 用 ai-credit-collector 领取今天的额度，只做核对和领取，领完把每个平台的结果报给我。

**C. 定时自动跑（装一次，天天自己领）**

在 `assets\workbench` 里执行一次：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-schedule.ps1 -Time 09:30
```

- 它注册一个每天 09:30 的计划任务 `AI Credit Collector Daily`，用**当前用户、仅登录时运行**（UI Automation 必须有解锁的桌面）。
- 到点没开机 / 没登录不会丢：任务设了「错过就在可用时补跑」，你登录后会自动补一次。
- 想换时间就带新时间再跑一次；不想要了就加 `-Uninstall`。
- 窗口会显示进度和逐项结果，10 秒后自动关闭。默认在 `%LOCALAPPDATA%\AI Credit Collector` 查看 `最近一次自动领取.txt` 和历史日志 `scheduled.log`。退出码 0 只表示程序正常结束，到账情况以逐项结果为准。

**C 的前置条件**：定时任务只按你事先授权的日期范围领取。第一次用之前，先让豆包执行一次授权（把日期换成你想要的区间）：

```powershell
.\vendor\node\win-x64\node.exe panel\daily.mjs authorize --ids=workbuddy,lobsterai,monkeycode --from=2026-12-12 --through=2027-01-11 --approved
```

没有有效授权时，任务会提示跳过，不访问领取页面。

---

## 4. 包里有什么

```
ai-credit-collector\
├─ QUICKSTART.md            ← 你在看的这份：给人看的安装/使用说明
├─ SKILL.md                 ← 给 AI 看的入口（能力边界、命令、授权点）
├─ README.md                ← 版本要点与文档索引
├─ references\
│   ├─ assistant-guide.md   ← 给 AI 的执行手册（标准流程、状态判定、故障处置）
│   ├─ platforms.md         ← 各平台官方入口 + 领取路径 + 回执特征
│   ├─ desktop-windows.md   ← WorkBuddy / 龙虾 的窗口结构与排障
│   ├─ schedule.md          ← 定时配置与验收
│   └─ changes.md           ← 每个版本改了什么、怎么验证的
└─ assets\workbench\        ← 真正干活的程序（自带 Node、自带 Skill 副本）
```

---

## 5. 常见问题

**Q：这是「本地补丁」吗？会不会改坏官方程序？**
不改。它既不注入也不替换任何官方文件，只是在**你自己的电脑上**用 UI Automation / 浏览器自动化去读官方界面、点官方按钮，跟人手动点的效果一样。官方客户端升级后，如果控件路径变了，本包需要跟着更新（见 `references/changes.md`）。

**Q：会不会把我开着的客户端关掉？**
Windows 会用辅助功能参数启动需要的客户端。已运行的客户端不会被强制退出或重启。无法读取时先保存工作，由用户决定是否退出后再核对。若 WorkBuddy 是当前助手，请保留宿主会话。对本轮启动的客户端仅请求正常关窗，可能留在托盘。

**Q：为什么要点「Buddy加油站」之后又把窗口缩回去？**
WorkBuddy 的领取入口是左下角头像 → `Buddy加油站`，点进去只会出现领取面板；要点面板右上角把它收起来，主界面的余额/领取状态才会刷新。**不要点下半部分的「去邀约」**，那是外链活动页，不是领取入口。

**Q：某些平台显示 `login` 或 `verify`？**
登录态过期了，或者需要验证码/扫码/实名。工作台不会代做验证，按提示自己在官网或客户端登一次，再让豆包复核。

**Q：显示 `unknown`？**
界面读到了但判定不了（一般是平台改版，或回执文案变了）。这时让它打开官方明细读一次，或按 `references/desktop-windows.md` 的排障段贴出诊断信息，再更新包。

**Q：端口 4373 被占用？**
加参数换端口：`start-windows.ps1 -Port 4374`，CLI 和定时命令同样带 `--port=4374`。

**Q：换电脑 / 重装系统怎么办？**
把整个目录复制过去，重新走第 2 步。登录态和记录都在 `%LOCALAPPDATA%\AI Credit Collector`，不会跟着目录走；换机时需要重新登录各平台，也建议重跑一次 `install-schedule.ps1`。

**Q：怎么彻底删掉？**
`install-schedule.ps1 -Uninstall` → 删掉解压目录 → 删掉 `%LOCALAPPDATA%\AI Credit Collector`。没有注册表项、没有系统服务。