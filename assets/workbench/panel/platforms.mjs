const catalog = [
  {
    id: "monkeycode", name: "MonkeyCode", short: "MC", color: "mint",
    kind: "网页签到", unit: "积分", description: "控制台侧栏 · 签到领积分",
    url: "https://monkeycode-ai.com/console/tasks", hosts: ["monkeycode-ai.com", "www.monkeycode-ai.com"],
  },
  {
    id: "wps", name: "WPS 灵犀", short: "W", color: "violet",
    kind: "网页签到", unit: "智点", description: "智点余额 · 任务中心",
    url: "https://lingxi.kdocs.cn/", hosts: ["lingxi.kdocs.cn"], loginHosts: ["account.wps.cn"],
  },
  {
    id: "mingjing", name: "明镜 AI", short: "镜", color: "sky",
    kind: "网页签到", unit: "积分", description: "用户中心 · 每日签到",
    url: "https://mingjingai.com/web/user/signin", hosts: ["mingjingai.com", "www.mingjingai.com"],
  },
  {
    id: "omnibiu", name: "Omnibiu 比优", short: "O", color: "amber",
    kind: "网页签到", unit: "积分", description: "创作首页 · 每日签到入口",
    url: "https://www.omnibiu.com/", balanceUrl: "https://www.omnibiu.com/wallet",
    hosts: ["www.omnibiu.com", "omnibiu.com"],
  },
  {
    id: "raccoon", name: "商汤小浣熊", short: "浣", color: "rose",
    kind: "网页领取", unit: "积分", description: "资源用量 · 领取每日积分",
    url: "https://www.xiaohuanxiong.com/work?lang=zh", hosts: ["www.xiaohuanxiong.com", "xiaohuanxiong.com"],
  },
  {
    id: "jimeng", name: "即梦 AI", short: "即", color: "violet", unit: "积分",
    kind: "登录福利", description: "创作台 · 积分余额和每日明细",
    url: "https://jimeng.jianying.com/ai-tool/home", hosts: ["jimeng.jianying.com"],
  },
  {
    id: "xiaoyunque", name: "小云雀", short: "雀", color: "sky", unit: "积分",
    kind: "登录福利", description: "积分面板 · 积分记录",
    url: "https://www.xiaoyunque.com/home",
    hosts: ["www.xiaoyunque.com", "xiaoyunque.com", "xyq.jianying.com", "xiaoyunque.jianying.com"],
  },
  {
    id: "pai", name: "拍我 AI", short: "拍", color: "mint", unit: "积分",
    kind: "网页签到", description: "创作台 · 领取积分",
    url: "https://pai.video/", hosts: ["pai.video", "www.pai.video"],
    pausedSince: "2026-12-07", pauseReason: "拍我 AI 官网公告自 2026 年 12 月 7 日起暂停网站和 App 服务。",
    noticeUrl: "https://pai.video/feed/433668499546797",
  },
  {
    id: "codearts", name: "华为云码道", short: "码", color: "rose", unit: "积分",
    kind: "网页签到", description: "头像 · 活动福利",
    url: "https://codearts.huaweicloud.com/portal/", hosts: ["codearts.huaweicloud.com", "console.huaweicloud.com"],
  },
  {
    id: "jiaotu", name: "椒图 AI", short: "椒", color: "rose", unit: "花椒粒",
    kind: "登录福利", description: "创作台 · 账户积分",
    url: "https://www.jiaotuai.cn/studio", hosts: ["www.jiaotuai.cn", "jiaotuai.cn"],
  },
  {
    id: "universe", name: "宇宙第一工作台", short: "宇", color: "violet", unit: "积分",
    kind: "网页签到", description: "工作台 · 签到领 5 分",
    url: "https://yuzoudiyigongzuotai.cn/tie-tu", hosts: ["yuzoudiyigongzuotai.cn", "www.yuzoudiyigongzuotai.cn"],
  },
  {
    id: "modelscope", name: "魔搭 ModelScope", short: "魔", color: "sky", unit: "魔粒",
    kind: "登录福利", description: "我的魔粒 · 发放记录",
    url: "https://modelscope.cn/magicube/usage?tab=earn", hosts: ["modelscope.cn", "www.modelscope.cn"],
  },
  {
    id: "miaoda", name: "百度秒哒", short: "哒", color: "amber", unit: "秒点",
    kind: "登录福利", description: "个人免费版 · 秒点详情",
    url: "https://www.miaoda.cn/", hosts: ["miaoda.cn", "www.miaoda.cn"],
  },
  {
    id: "meoo", name: "秒悟 Meoo", short: "秒", color: "mint", unit: "积分",
    kind: "登录福利", description: "账户 · 订阅与用量",
    url: "https://meoo.com/", hosts: ["meoo.com", "www.meoo.com"],
  },
  {
    id: "coze", name: "扣子 Coze", short: "扣", color: "violet", unit: "积分",
    kind: "登录福利", description: "订阅管理 · 积分管理",
    url: "https://www.coze.cn/", hosts: ["www.coze.cn", "coze.cn", "lite.trae.cn"],
    move: { day: "2026-12-11", url: "https://lite.trae.cn/" },
  },
  {
    id: "workbuddy", name: "WorkBuddy", short: "WB", color: "sky",
    kind: "桌面端", unit: "积分", description: "客户端侧栏 · Buddy 加油站",
    desktop: true, native: true, rewardPage: "Buddy 加油站",
    download: "https://www.codebuddy.cn/work/",
  },
  ...[
    ["doubao", "豆包工作", "豆", "额度", "天天领额度", "https://www.doubao.com/"],
    ["trae", "TRAE 中国版", "T", "积分", "账号菜单签到", "https://www.trae.cn/"],
    ["qoder", "Qoder 中国版", "Q", "Credits", "用量面板 · 礼物", "https://qoder.cn/"],
    ["minimax", "MiniMax Code", "M", "积分", "每日免费积分", "https://agent.minimax.cn/download"],
    ["lobsterai", "网易有道龙虾", "虾", "积分", "每日积分礼", "https://lobsterai.youdao.com/"],
    ["skywork", "Skywork 天工", "天", "积分", "试用权益", "https://skywork.ai/desktop/zh/index.html"],
  ].map(([id, name, short, unit, rewardPage, download]) => ({
    id, name, short, unit, description: "官方客户端 · " + rewardPage +
      (id === "qoder" ? " · 限试用、个人付费或会员卡" : ""), rewardPage, download,
    desktop: true, native: true, verifyOnly: id === "skywork", color: "sky", kind: "桌面端",
  })),
];

const inactiveIds = new Set([
  "pai", "qoder", "codearts", "universe", "meoo",
  "modelscope", "doubao", "trae", "minimax", "skywork",
]);
export const platforms = catalog.filter(({ id }) => !inactiveIds.has(id));
export const byId = new Map(platforms.map((platform) => [platform.id, platform]));

export function platformForDay(platform, day) {
  return platform.move && day >= platform.move.day ? { ...platform, url: platform.move.url } : platform;
}

export function supportedOnHost(platform, system = process.platform) {
  return !platform.native || system === "darwin" ||
    (system === "win32" && ["workbuddy", "lobsterai"].includes(platform.id));
}

export function servicePaused(platform, day) {
  return Boolean(platform.pausedSince && day >= platform.pausedSince);
}

const signupSites = new Set(["monkeycode", "wps", "mingjing", "omnibiu", "raccoon", "pai", "codearts", "jiaotu", "universe"]);
export function dailyAction(platform) {
  if (platform.desktop) return platform.verifyOnly ? "check" : "claim";
  return signupSites.has(platform.id) ? "claim" : "check";
}

export function rewardCycle(id, now = new Date()) {
  return beijingDay(id === "qoder" ? new Date(now.getTime() - 10 * 60 * 60 * 1000) : now);
}

export function beijingDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"].map((key) => parts.find((part) => part.type === key).value).join("-");
}
