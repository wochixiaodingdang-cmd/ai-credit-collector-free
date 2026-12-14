# 豆包、WorkBuddy、DeepSeek Harness 本地调用

基于 AI 额度工作台（作者 zhyxing）修改 · v0.7.0-beta.10 · 2026-12-14

完整包解压后，找到 assets/workbench。轻量 Skill 包只提供操作说明，需要配合完整安装目录。三个助手均可通过同一用户桌面上的本地 PowerShell 运行。仅能聊天或在远程容器执行命令的会话无法访问本机登录状态。

| 助手 | 开始方式 |
| --- | --- |
| 豆包 | 在可运行本机命令的会话提供解压后的完整目录和下方提示词。 |
| WorkBuddy | 将 assets/workbench 作为本地工作目录，读取 skills/ai-credit-collector/SKILL.md。也可以手动打开根目录 SKILL.md。若正在 WorkBuddy 内下达任务，不要退出宿主。 |
| DeepSeek Harness | 在本地会话打开 assets/workbench，读取 .agents/skills/ai-credit-collector/SKILL.md。没有自动发现时直接给出文件路径。 |

## 可直接交给助手的话

> 请使用我给出的完整安装目录。在 assets/workbench 下用 assistant.ps1 先执行 preflight、start、plan 和 state，核对运行版本并告诉我面板地址。只读取本机状态，等我指定平台和操作后再访问官网。账号登录和验证交还给我。未经我确认不要改定时设置。

## Windows 调用示例

从任意目录调用时，把第一行替换为实际脚本的绝对路径。每条命令单独执行，直接传入绝对路径也可以。不要依赖前一次会话的当前目录或环境变量。

~~~powershell
$tool = 'D:\Tools\ai-credit-collector\assets\workbench\assistant.ps1'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action preflight
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action start
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action plan
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action state
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action status
~~~

preflight 检查环境。start 在本机启动或复用面板并输出地址，首次可能提示安装 Ego。plan 列出支持平台。state 返回运行版本和本机记录。status 查看授权有效期及今日汇总。默认优先 4373，遇到旧工作台时可使用 4374。若指定端口，start 和后续访问面板的操作都传相同的 -Port。

## 需要用户分别确认的操作

用 plan 中的平台 ID 替换示例，只执行已授权的那一行。多个 ID 用英文逗号分隔，整体加引号。check 允许访问官网及客户端，网站可能在登录时自动赠送积分。claim 只用于当天的免费领取。run 按各平台规则批量处理并写入日报。balance 单独读取余额及有效期。connect 打开登录交接，用户确认登录完毕后才用 resume。

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action check -Ids "wps,monkeycode" -Approved
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action claim -Ids "wps,monkeycode" -Approved
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action run -Ids "wps,jimeng" -Approved
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action balance -Ids "wps" -Approved
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action connect -Ids "wps" -Approved
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$tool" -Action resume -Approved
~~~

请按平台逐一报告状态和原单位。claimed 表示新到账，already 表示已领，automatic 表示自动发放。金额为 null 时填“未显示”。若有 review，请分开说明历史回执和最近复核。unconfirmed 表示已提交但到账不明，只做核对。登录、验证码和付费提示留给用户处理。记录和授权都保存在本机，分享时请勿附加数据目录。
