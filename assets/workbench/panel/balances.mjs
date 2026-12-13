export const expiryRules = {
  raccoon: {
    text: "每日赠分自领取日起有效 7 天（含当天）。",
    daysUntilEnd: 6,
    url: "https://doc.xiaohuanxiong.com/zh-hans/saas-user/user_manual/office_app/points_rules.html",
  },
  jimeng: {
    text: "每日免费积分或额度在当天 24:00 清零。",
    daysUntilEnd: 0,
    url: "https://lf26-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/dreamina/bbb8a810-1fd5-4962-a24a-9b01acd3dec4.html",
  },
  xiaoyunque: {
    text: "每日赠分当天清零。",
    daysUntilEnd: 0,
    url: "https://xyq.jianying.com/pricing",
  },
  jiaotu: {
    text: "每日签到赠分次日重置，当日未用完的赠分不会累积。",
    daysUntilEnd: 0,
    url: "https://www.jiaotuai.cn/question.html",
  },
  coze: {
    text: "每日登录活动赠分自实际发放起有效 1 天。",
    url: "https://docs.coze.cn/guides_coze_points_activity_rules",
  },
};

const issues = {
  unknown: "上次核对未读到可确认的账户总余额。",
  login: "官方页面提示需要重新登录。",
  verify: "官方页面提示需要验证。",
  permission: "本机助手需要辅助功能权限。",
  unavailable: "本轮无法读取官方页面或客户端。",
  paused: "平台官网公告暂停服务。",
};

const missingAmount = {
  entry_not_found: "本轮未定位到官方余额入口。",
  amount_not_found: "已尝试打开官方余额明细，未识别到账户总额。",
  conflicting_totals: "官方界面显示多个候选数值，无法确认哪个是账户总额。",
  outside_official_page: "页面跳出了已配置的官方余额页面。",
  window_missing: "本轮没有读到官方客户端的主窗口。",
  windows_client_balance: "Windows 客户端目前支持领取与到账核对。余额请在客户端查看。",
};

function balanceDetail(status, reason, hasExpiry) {
  if (status === "balance" && hasExpiry) return "已读到到期批次，账户总余额仍待核对。";
  if (status === "unknown" && Object.hasOwn(missingAmount, reason)) return missingAmount[reason];
  return issues[status];
}

export function balanceSnapshot(row, { id, day, at, binding }) {
  const amount = row?.status === "balance" && Number.isFinite(row.amount) &&
    row.amount >= 0 && row.amount <= 999_999_999 ? row.amount : null;
  const expires = new Map();
  if (row?.status === "balance" && Array.isArray(row.expires)) {
    for (const entry of row.expires.slice(0, 24)) {
      if (!entry || !["dailyGrant", "upcoming"].includes(entry.scope) ||
          !/^20\d\d-\d\d-\d\d$/.test(entry.day) || entry.day < day ||
          (entry.time != null && !/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(entry.time))) continue;
      const date = new Date(entry.day + "T00:00:00Z");
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== entry.day) continue;
      const { scope, day: dueDay, time = null } = entry;
      if (time && new Date(dueDay + "T" + time + ":00+08:00") <= new Date(at)) continue;
      const quantity = scope === "upcoming" && Number.isFinite(entry.amount) &&
        entry.amount > 0 && entry.amount <= 999_999_999 ? entry.amount : null;
      expires.set(scope + dueDay + time + (quantity ?? ""), { scope, day: dueDay, time,
        ...(quantity === null ? {} : { amount: quantity }) });
    }
  }
  const status = amount !== null || expires.size ? "balance" : Object.hasOwn(issues, row?.status) ? row.status : "unknown";
  const source = amount !== null ? (["breakdown", "ledger"].includes(row.source) ? row.source : "official") : undefined;
  return {
    id, status, at, binding, amount, source,
    detail: amount === null ? balanceDetail(status, row?.reason, expires.size > 0) : undefined,
    expires: [...expires.values()].sort((a, b) => (a.day + (a.time || "")).localeCompare(b.day + (b.time || ""))),
  };
}
