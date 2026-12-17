# AI 额度工作台

把每天要翻的十几个页面，变成一张能核对的领取记录。

新版首页每天选读一条 AI 官方消息，优先关注额度和计费。可在页脚关闭。详见[更新记录](RELEASE.md)。

**[下载完整安装包 →](https://github.com/wochixiaodingdang-cmd/ai-credit-collector-free/releases/latest)**　·　[首次使用](QUICKSTART.md)　·　[豆包 / WorkBuddy / DeepSeek Harness](references/hosts.md)　·　[许可](LICENSE)

> 基于 AI 额度工作台（作者 zhyxing）修改 · 2026-12-17 · v0.7.0-beta.12。源码公开，个人免费使用，禁止商用。修改内容见 [变更记录](references/changes.md)。

### 自己决定自动领取多久

在首页「每日自动领取」旁打开「自动领取设置」，选择平台和开始日期。选择「指定结束日期」时包含结束当天，首次默认 7 天。选择「长期有效」并点「确认长期授权」后，一直有效到手动关闭或修改。

保存授权不会立即领取，也不会创建或更改系统定时任务。已有定时任务无需重装。运行时间仍由系统或本机助手管理。换账号后请重新确认授权范围。 需要停用时，点击「关闭授权」并确认。

### Windows 定时运行

运行时可看到当前批次、等待时间和每家平台的领取结果。结果保留 10 秒后窗口自动关闭。在文件资源管理器地址栏输入 `%LOCALAPPDATA%\AI Credit Collector`，打开 `最近一次自动领取.txt` 即可回看。已有定时任务请参阅[升级步骤](RELEASE.md#已在使用定时任务)。

![使用演示数据呈现的 AI 额度工作台](preview.jpg)

## 第一次用，先选一个平台

1. 前往 [Releases](https://github.com/wochixiaodingdang-cmd/ai-credit-collector-free/releases/latest)，展开 **Assets**，下载文件名以 `ai-credit-collector-full-` 开头的 ZIP。GitHub 自动生成的 Source code 和轻量 Skill 都不包含完整运行环境。
2. 在 Windows 10 / 11 x64 上完整解压。进入 `assets/workbench`，双击 `Start-Windows.cmd`。启动器会查找 Ego Lite，未安装时会下载并检查安装程序签名。首次引导与各站登录由本人完成。
3. 在面板取消全选，只勾一个常用平台。点「核对今日额度」，确认授权范围。官方页面显示可领时，再点「一键领取」并确认。
4. 在「领取记录」里看本次结果和官方依据。金额未知时保留空值。显示「未确认到账」时，先去官方明细复核，避免重复提交。

macOS 保留启动脚本 `/bin/bash ./start-macos.sh`，本次验证环境为 Windows。需要定时运行时，先明确平台、起止日和时间，再按 [定时说明](references/schedule.md) 配置。保持电脑开机、同一用户登录且桌面解锁。

## 支持哪些平台

| 入口 | 平台 |
| --- | --- |
| Ego 浏览器 | MonkeyCode、WPS 灵犀、明镜 AI、Omnibiu 比优、商汤小浣熊、即梦 AI、小云雀、椒图 AI、百度秒哒、扣子 |
| 官方客户端 | WorkBuddy、网易有道龙虾 |

有的平台需要签到，有的平台登录后直接发放。可领取时按授权操作，自动发放的额度通过官方明细核对。支持的网页平台可单独查询余额和有效期，客户端余额及到期日暂未接入。

## 运行范围与隐私

- 面板仅监听本机回环地址。网页使用本机 Ego 浏览器的登录会话，桌面端使用官方客户端。操作会访问平台，可能唤起窗口或切换焦点。
- 不要把密码、验证码、Cookie 或浏览器资料交给助手。登录、扫码、验证由本人处理。遇到付费提示请停止。
- Windows 默认记录目录为 `%LOCALAPPDATA%\AI Credit Collector`。截图默认关闭。反馈问题时请勿上传记录、登录信息、授权文件或未打码截图。
- 使用前确认平台规则允许你的操作。平台活动、资格、页面及到账情况会变化，工具不承诺每日到账。不提供代领服务，与各平台没有隶属关系。

## 从源码运行

源码仓库不签入 Node 可执行文件。开发者可使用 Node.js 24 和已配置进 PATH 的 Ego CLI，在 `assets/workbench` 目录运行以下命令。

~~~sh
node --test test/*.test.mjs
node panel/server.mjs
~~~

面板默认地址为 http://127.0.0.1:4373/ 。Windows 桌面判定测试可用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File test/windows-reward.test.ps1`。完整安装包自带 Node，校验信息见 [运行时清单](assets/workbench/vendor/node/manifest.json)。

## 验证记录

2026 年 12 月 17 日，Windows 下 59 项 Node 测试和两组客户端模拟回执通过。已验证工作台关闭和已打开时的定时启动、结果保存和自动退出。测试结果不代表所有平台均能到账。面板图片使用演示数据。

## 许可与反馈

个人自用免费，原样分享须保留署名及完整许可。禁止商用转售、付费捆绑或收费代领。详见 [LICENSE](LICENSE) 和 [NOTICE](NOTICE)。如有问题，请通过 [Issues](https://github.com/wochixiaodingdang-cmd/ai-credit-collector-free/issues) 说明系统版本、工作台版本、平台名称、操作步骤和脱敏结果。
