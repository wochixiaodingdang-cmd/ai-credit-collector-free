# AI 执行手册

[助手调用与示例](hosts.md) · 默认优先 4373，遇到旧版工作台时自动尝试 4374。以启动器实际返回地址为准。显式指定端口时，服务版本不一致会报错。不要并行操作共用数据的两个版本。

这份文件是给**助手**看的操作手册，不是给用户看的。用户把解压目录交给你时，按这里走。
更上层的能力边界和授权原则在 [SKILL.md](../SKILL.md)；各平台入口在 [platforms.md](platforms.md)；Windows 客户端窗口结构在 [desktop-windows.md](desktop-windows.md)；定时在 [schedule.md](schedule.md)。

---

## 1. 你的任务边界

**做**：启动工作台、核对今日领取状态、在用户授权后点领取、读官方回执、报告余额/到期、按用户要求装定时任务。

**不做**：
- 不碰验证码、扫码、实名认证、支付；遇到就停下来交给用户。
- 不点「去邀约 / 邀请好友 / 分享得积分 / 开通会员 / 领取试用」这类外链或付费入口。
- 不关用户自己开着的客户端；不改用户的其他文件；不把登录态、截图、账号信息发到本机以外。
- 不在没有明确「领取」授权时直接领。核对（`check`）与领取（`claim`）是两次授权。

判据：**只要不是"读状态"或"点当天的免费领取按钮"，就先问用户。**

---

## 2. 环境预检

工作目录 = 解压后的 `assets\workbench`（必须同时存在 `panel/server.mjs` 和 `vendor/node/manifest.json`）。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start-windows.ps1 -Check
```

输出一行 JSON，字段含义：

| 字段 | 期望 | 不是期望值时 |
| --- | --- | --- |
| `node` / `architecture` | 版本号 / `win-x64` | 包不完整，让用户重新解压完整 ZIP |
| `egoAvailable` | `true` | 正常启动会自动从官网下载并校验签名安装 Ego Lite，需要用户点安装器 |
| `desktop.status` | `available` | `permission`/`unknown`：当前不是本机交互桌面（远程会话、服务会话、锁屏）。让用户在本机解锁后重试 |
| `clients.workbuddy` / `clients.lobsterai` | `available` | `missing`：没装；让用户从官网装并登录。`not_checked`：先解决 desktop |

预检是只读的，不需要额外授权。

---

## 3. 标准流程

### A. 首次安装（用户第一次用这个包）

1. 跑 `-Check`，把上表结论用一句话报给用户。
2. 去掉 `-Check` 启动：`powershell -NoProfile -ExecutionPolicy Bypass -File .\start-windows.ps1`（想不自动开浏览器就加 `-NoOpen`）。把返回的地址（默认 `http://127.0.0.1:4373/`）给用户。
3. 需要登录的平台：`.\vendor\node\win-x64\node.exe panel\cli.mjs connect <平台ID> --approved`，然后把窗口交给用户，**等用户说"登好了"**再 `resume`。
4. 跑一次核对（`check`）作为基线，报告每站状态。**此时不要领取**，除非用户已经说了要领。

### B. 每天领取（日常）

```powershell
.\vendor\node\win-x64\node.exe panel\cli.mjs state                      # 看平台 ID 和登录态
.\vendor\node\win-x64\node.exe panel\cli.mjs check <ID...> --approved   # 核对
.\vendor\node\win-x64\node.exe panel\cli.mjs claim <ID...> --approved   # 领取（需用户已授权）
```

一次跑完全部：`.\vendor\node\win-x64\node.exe panel\daily.mjs run --ids=<ID,ID> --approved`。

**参数语法陷阱**：本包所有 CLI 只认等号形式（`--ids=a,b`、`--port=4374`、`--status=claimed`）。写成空格分隔（`--port 4374`）会报「参数格式无效」，看起来像平台范围错误，其实是解析失败。

### C. 余额与有效期

`... cli.mjs balance <ID...> --approved`。只读官方账户明细，不点领取。结果写入本机 `records.json`。

### D. 定时（用户要"每天自动领"时）

在首页「每日自动领取」旁打开「自动领取设置」，选择平台和开始日期。选择「指定结束日期」时包含结束当天，首次默认 7 天。选择「长期有效」并点「确认长期授权」后，一直有效到手动关闭或修改。 保存授权不会立即领取，也不会创建或更改系统定时任务。已有定时任务无需重装。运行时间仍由系统或本机助手管理。换账号后请重新确认授权范围。

助手仅在用户明确要求长期授权时，才可将固定期限命令中的 `--through=YYYY-MM-DD` 替换为 `--unlimited`，同时保留 `--from`、`--ids` 和 `--approved`。两种期限参数互斥。

1. 用命令行配置固定期限时，请用户确认范围和日期。
   `... panel\daily.mjs authorize --ids=<ID,ID> --from=YYYY-MM-DD --through=YYYY-MM-DD --approved`
2. 装任务：`powershell -NoProfile -ExecutionPolicy Bypass -File .\install-schedule.ps1 -Time 09:30`
3. 验证任务状态和 scheduled.log。日志中的 exit code 0 表示命令正常结束。核对 verified、各平台结果和 skipped 才能判断是否到账。
4. 卸载：同一脚本加 `-Uninstall`。

定时任务用**当前用户 + 仅登录时运行 + 错过补跑**。不要改成"不管用户是否登录"，那样 UI Automation 拿不到桌面，客户端平台必然失败。

---

## 4. 结果怎么判读

`check` / `claim` 返回的 `status`：

| status | 含义 | 你该做什么 |
| --- | --- | --- |
| `ready` | 当日可领 | 仅在已获领取授权时提交 |
| `unconfirmed` | 已尝试但没有可核验回执 | 只做核对 |
| `automatic` | 官方记录显示自动发放 | 报原单位和数额 |
| `claimed` | 本轮点到并读到到账回执 | 报金额和回执原文 |
| `already` | 今天已经领过（读到"已领取"或当日入账行） | 如实说"今天已领"，不要重复点 |
| `login` | 登录态失效 | 交给用户登录，登完 `resume` 再复核 |
| `verify` | 需要验证码/扫码/实名 | 停下，交给用户；不要尝试绕过 |
| `unknown` | 界面读到了但判定不了（多为改版） | 打开官方明细人工读一次；仍不明就报 `unknown` 并附诊断信息 |
| `window` / `accessibility` | 客户端窗口没起来 / 读不到控件 | 见 `desktop-windows.md` 排障段；常见是客户端刚启动不到 40 秒 |
| `paused` | 该平台当日暂停（服务维护/规则变更） | 跳过，别重试 |

报告口径：**只说官方页面/回执能证明的事**。金额不确定就写"未确认"。`already` 与 `claimed` 不要混为一谈。

---

## 5. Windows 客户端（WorkBuddy / 龙虾）要点

- 客户端没开时工作台会**自己拉起**（自动带 Chromium 无障碍参数），冷启动约 55 秒，窗口会短暂出现，属正常。
- Windows 会用辅助功能参数启动需要的客户端。已运行的客户端不会被强制退出或重启。无法读取时先保存工作，由用户决定是否退出后再核对。若 WorkBuddy 是当前助手，请保留宿主会话。对本轮启动的客户端仅请求正常关窗，可能留在托盘。
- WorkBuddy 路径：左下角头像 → `Buddy加油站`（只点这一行，**下半部分的「去邀约」是外链，禁止点**）→ 出现领取面板 → 点面板的收起/缩回 → 主界面才刷新出领取状态。
- 龙虾（lobsterai）路径：左下 `我的` → 菜单整行 `每日积分礼 立即领取`（已领会变成 `已领取` 且不可点）→ 回执 `奖励到账啦` / `+100积分` / `有效期30天`。进页面若弹 `0.01解锁1000` 推广窗，先关掉。
- 这两条都必须有**无障碍参数**启动才读得到 UIA 树，普通启动读不到——不要以为"客户端开着就行"。

---

## 6. 遇到问题时的顺序

1. 面板起不来 → 看是不是 `plugin.json` 坏了（BOM 会让 `JSON.parse` 报 `Unexpected token '\uFEFF'`）；重新解压。
2. CLI 报连接失败 → 先确认面板在跑（`start-windows.ps1 -NoOpen`），端口一致。
3. 平台结果全是 `login` → 登录态过期，走登录交接，别硬试。
4. 结果和行为对不上 → 先读 `references/changes.md` 看这个平台上次实测的方式和值，再决定要不要重探界面。
5. 真改版了 → 用 Ego 打开官方页面，按 `platforms.md` 的结构重新定位入口，改完跑 `node --test test\ego.test.mjs test\panel.test.mjs test\daily.test.mjs` 和 `test\windows-reward.test.ps1`。

---

## 7. 回执示例

> 今天核对 2 个平台。即梦自动到账 40 积分，WorkBuddy 显示本轮已领，未显示金额。

只报告实际回执，未确认的项目单独列出。
