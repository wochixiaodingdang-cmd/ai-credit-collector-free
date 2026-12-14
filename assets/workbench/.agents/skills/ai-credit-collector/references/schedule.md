# 定时配置与验收

运行日期使用北京时间。选择以下命令中的起止日时，只使用用户明确批准的日期。当前平台清单可用 `node panel/daily.mjs plan` 展示。

```sh
node panel/daily.mjs run --ids=wps,xiaoyunque --approved
node panel/daily.mjs authorize --ids=wps,xiaoyunque --from=YYYY-MM-DD --through=YYYY-MM-DD --approved
node panel/daily.mjs scheduled
node panel/daily.mjs status
```

`run` 执行本次实测。`authorize` 只保存本机的日期和平台范围，不触发访问。按已授权时间执行 `scheduled` 的调度来源任选其一：包内 `install-schedule.ps1`（推荐，注册每天一次的 Windows 计划任务并调用 `run-daily.ps1`）、系统任务计划程序、或本机助手（豆包 / WorkBuddy / Codex 等）自带的定时。工作目录指向完整工作台目录。运行命令应等待结果返回。需要提前停止时，在创建任务的入口暂停。超过获批的结束日期后，命令会在访问平台前退出。

本机工作台服务可以由脚本启动。日常任务使用已登录的本机桌面会话。macOS 原生客户端运行需要辅助功能授权，Windows 原生客户端需要同一用户的交互桌面（会自行拉起客户端，跑完只关掉自己拉起的那个）。定时任务应先用系统对应启动器确保面板可访问，再用捆绑的 Node.js 运行 `scheduled`。Ego 会话留在原浏览器，桌面会话留在各自客户端。日期、领取结果和可确认的数量保存在本地数据目录。定时执行关闭截图。

## Windows 运行结果

计划任务调用 `run-daily.ps1` 时，工作台未打开也可执行。脚本会显示批次、等待时间和逐项结果，结果显示 10 秒后退出。临时服务随任务结束关闭，已在使用的同版本服务保持运行。Ego Lite 缺失时，请先手动启动工作台完成安装。

默认结果文件是 `%LOCALAPPDATA%\AI Credit Collector\最近一次自动领取.txt`。自定义 `CREDIT_DATA_DIR` 时在该目录查看。每次执行都会覆盖上次摘要。查看 `scheduled.log` 可追溯历次执行，运行 `node panel/daily.mjs status` 可查看包含后续核对的当日状态。

## 验收

按下列条件验收。

- 同一个北京时间自然日并发触发定时命令，只有一个运行进入平台。次日重新核对当日的结果。
- 平台已有当日确认回执时，领取不再次提交。点击后未见回执或页面中断时，之后只核对官方明细。
- 自动发放站使用当日明细判断。注册赠送、订阅、试用、余额和往日奖励不计入今日每日到账。
- 一组网站故障后继续其他组。Ego 正由用户处理登录时，客户端仍可运行，网页组在用户交回控制后恢复。
- 运行测试只能验证调度和程序行为。平台稳定性要用多天真实回执观察。

默认优先 4373，遇到旧版工作台时自动尝试 4374。以启动器实际返回地址为准。显式指定端口时，服务版本不一致会报错。不要并行操作共用数据的两个版本。日志中的 exit code 0 表示命令正常结束。核对 verified、各平台结果和 skipped 才能判断是否到账。
