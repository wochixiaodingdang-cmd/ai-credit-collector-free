import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../panel/ego-workflow.js", import.meta.url), "utf8");
const platform = { id: "monkeycode", url: "https://monkeycode-ai.com/console/tasks", hosts: ["monkeycode-ai.com"] };

async function run(mode, frames, { prior, resume, screenshots, platforms = [platform], webPlatforms,
  tabs = [{ url: "about:blank", label: "p1" }], pageBudgetReached = false } = {}) {
  const activity = { clicks: [], reads: 0, screenshots: 0, navigations: 0, finished: 0, handedOff: 0 };
  const tabActions = { navigated: [], adopted: [], retention: [] };
  const createPage = (id) => ({
    id,
    goto: async (url) => {
      activity.navigations += 1;
      tabActions.navigated.push({ id, url });
    },
    // 平台前置探测（侧栏签到、头像菜单、公告清理）拿不到 config，按“页面未满足条件”应答，
    // 不占用脚本化的扫描帧，否则会抢走本应交给点击循环的第一帧。
    evaluate: async (fn, arg) => {
      if (arg === undefined) return false;
      return frames[Math.min(activity.reads++, frames.length - 1)];
    },
    mouse: { click: async (x, y) => { activity.clicks.push({ x, y }); } },
    waitForTimeout: async () => {},
    screenshot: async () => { activity.screenshots += 1; },
  });
  let newCount = 0;
  const task = {
    tabs: async () => tabs.map((tab, i) => ({ ...tab, page: createPage(`existing-${i}`) })),
    adopt: async (page) => {
      tabActions.adopted.push(page.id);
      return page;
    },
    newPage: async () => {
      if (pageBudgetReached) throw Object.assign(new Error("Page budget reached"), { name: "PageBudgetError" });
      return createPage(`new-${++newCount}`);
    },
    finish: async ({ keep }) => {
      activity.finished += 1;
      tabActions.retention.push(keep);
    },
    handOff: async () => { activity.handedOff += 1; },
  };
  let result;
  await vm.runInNewContext("(async () => {\n" + source + "\n})()", {
    URL,
    input: { mode, day: "2026-12-03", platforms, webPlatforms, resume, screenshots },
    listTaskSpaces: async () => prior ? [{ id: 33, name: "AI 免费额度领取面板", ownership: prior }] : [],
    taskSpace: async () => task,
    takeOverTaskSpace: async () => task,
    claimTaskSpace: async () => task,
    console: { log: (line) => { result = JSON.parse(line.split("CREDIT_COLLECTOR_RESULT ")[1]); } },
  });
  return { activity, result, tabActions };
}

const available = { status: "ready", phase: "claim", target: { x: 400, y: 200 } };
const receipt = { status: "confirmed", detail: "到账", amount: 100, clip: { x: 5, y: 5, width: 150, height: 30 } };

test("connect navigates and hands off without reading; pending sessions require explicit resume", async () => {
  const connecting = await run("connect", []);
  assert.deepEqual(connecting.activity, { clicks: [], reads: 0, screenshots: 0, navigations: 1, finished: 0, handedOff: 1 });
  const pending = await run("claim", [receipt], { prior: "agentDelegatedToUser" });
  assert.equal(pending.result.awaitingLogin, true);
  assert.equal(pending.activity.navigations, 0);
  const resumed = await run("check", [available], { prior: "agentDelegatedToUser", resume: true });
  assert.equal(resumed.result.results[0].status, "ready");
  assert.deepEqual(resumed.activity.clicks, []);
});

test("the next batch reuses the matching site tab and retains other official tabs", async () => {
  const wps = {
    id: "wps", url: "https://lingxi.kdocs.cn/", hosts: ["lingxi.kdocs.cn"], loginHosts: ["account.wps.cn"],
  };
  const tabs = [
    { url: "https://account.wps.cn/" },
    { url: platform.url },
    { url: "https://unrelated.example/" },
  ];
  const afterFinish = await run("check", [receipt], {
    prior: "user", tabs, webPlatforms: [platform, wps],
  });
  assert.deepEqual(afterFinish.tabActions.adopted, ["existing-1"]);
  assert.deepEqual(afterFinish.tabActions.navigated, [{ id: "existing-1", url: platform.url }]);
  assert.deepEqual(afterFinish.tabActions.retention, ["all"]);

  const afterLogin = await run("check", [receipt], {
    prior: "agentDelegatedToUser", resume: true, platforms: [wps],
    tabs: [{ ...tabs[0], label: "p1" }, { ...tabs[1], label: "p2" }],
  });
  assert.deepEqual(afterLogin.tabActions.navigated, []);
  assert.deepEqual(afterLogin.tabActions.retention, ["all"]);
});

test("a full Ego space reuses an inactive site tab temporarily and restores its official page", async () => {
  const jiaotu = { id: "jiaotu", url: "https://www.jiaotuai.cn/studio", hosts: ["www.jiaotuai.cn"] };
  const tabs = [
    { url: platform.url },
    ...Array.from({ length: 7 }, (_, i) => ({ url: "https://unrelated.example/" + i })),
  ];
  const checked = await run("check", [receipt], { prior: "user", platforms: [jiaotu],
    webPlatforms: [platform, jiaotu], tabs, pageBudgetReached: true });
  assert.deepEqual(checked.tabActions.navigated, [
    { id: "existing-0", url: jiaotu.url }, { id: "existing-0", url: platform.url },
  ]);
  assert.deepEqual(checked.tabActions.retention, ["all"]);
  assert.equal(checked.result.results[0].status, "already");
});

test("the runner clicks a known claim once and verifies a receipt before capturing its clip", async () => {
  const successful = await run("claim", [available, available, receipt], { screenshots: { monkeycode: "/temp/proof.png" } });
  assert.deepEqual(successful.activity.clicks, [{ x: 400, y: 200 }]);
  assert.equal(successful.result.results[0].status, "claimed");
  assert.equal(successful.result.results[0].amount, 100);
  assert.equal(successful.activity.screenshots, 1);

  const changedLayout = { ...available, target: { x: 457, y: 345 } };
  const unresolved = await run("claim", [available, changedLayout], { screenshots: { monkeycode: "/temp/proof.png" } });
  assert.deepEqual(unresolved.activity.clicks, [{ x: 400, y: 200 }]);
  assert.equal(unresolved.result.results[0].status, "unconfirmed");
  assert.equal(unresolved.activity.screenshots, 0);

  const ambiguousEntry = { ...available, phase: "entry" };
  const afterEntry = await run("claim", [ambiguousEntry, available]);
  assert.equal(afterEntry.activity.clicks.length, 1);
  assert.equal(afterEntry.result.results[0].status, "unconfirmed");

  const verification = await run("claim", [available, { status: "verify", detail: "官网要求完成验证。" }]);
  assert.equal(verification.activity.clicks.length, 1);
  assert.equal(verification.result.results[0].status, "verify");
});

function scanFixture({ id, hostname, allowedHost = hostname, path = "/", body, items = [], tables = [], mode = "scan" }) {
  const elements = [...items, ...(body || "").split("\n").filter((value) =>
    value && !items.some((item) => item.value === value)).map((value) => ({ value }))];
  const nodes = elements.map(({ value, type = "common", label = null, details, tagName, group }, index) => {
    const rect = { left: 20, top: 30 + index * 60, width: 210, height: 40 };
    const node = {
      type, tagName, innerText: value, children: [],
      parentElement: group ? { innerText: group, children: [], getBoundingClientRect: () => rect, closest: () => null } : null,
      getBoundingClientRect: () => ({ ...rect, x: rect.left, y: rect.top, right: rect.left + 210, bottom: rect.top + 40 }),
      closest: () => null, getAttribute: (name) => name === "aria-label" ? label : null,
      matches: (selector) => type === "income" && selector.includes("div.border-b.border-background-soft"),
      contains: (other) => other === node,
      querySelector: (selector) => type === "jimengPromo" && selector.includes(".lv-modal-close-icon") ?
        nodes.find((item) => item.type === "jimengClose") : details?.[selector] ? { innerText: details[selector] } : null,
    };
    return node;
  });
  for (let index = 0; index < nodes.length - 1; index += 1) nodes[index].nextElementSibling = nodes[index + 1];
  const document = {
    body: { innerText: body }, contains: (node) => nodes.includes(node),
    querySelectorAll: (selector) => {
      if (selector === ".lv-modal") return nodes.filter((node) => node.type === "jimengPromo");
      if (selector.includes("credit-amount-container")) return [];
      if (selector === "table") {
        const visibleFixture = { getBoundingClientRect: () => ({ width: 120, height: 40 }), closest: () => null };
        return tables.map((rows) => ({ ...visibleFixture, rows: rows.map((cells) => ({
          ...visibleFixture, cells: cells.map((innerText) => ({ innerText })),
        })) }));
      }
      if (selector.startsWith("[role=")) return nodes.filter((node) => node.type === "dialog");
      if (selector.startsWith("input[")) return nodes.filter((node) => node.type === "credential");
      if (selector === ".record-card") return nodes.filter((node) => node.type === "record");
      if (selector === '[class*="pointsRecordItem"]') return nodes.filter((node) => node.type === "xiaoyunqueReceipt");
      if (selector.startsWith("div.border-b")) return nodes.filter((node) => node.type === "income");
      if (selector.startsWith("button[class")) return nodes.filter((node) => node.type === "entry");
      return nodes;
    },
    querySelector: () => null,
    elementFromPoint: (_x, y) => nodes[Math.floor((y - 30) / 60)],
  };
  const scan = vm.runInNewContext(source.split("\nasync function processPage(")[0] + "\n" + mode, {
    location: { protocol: "https:", hostname, pathname: path },
    document, getComputedStyle: () => ({ visibility: "visible" }), innerWidth: 900, innerHeight: 800,
  });
  return scan({ id, hosts: [allowedHost], day: "2026-12-03", used: [] });
}

test("balance inspection stays read-only and keeps today's reward out of the balance", async () => {
  const fixture = { id: "raccoon", hostname: "www.xiaohuanxiong.com", mode: "scanBalance",
    items: [
      { type: "income", value: "每日积分发放 2026-12-03 00:00 · 有效期至 12-09 24:00 +300" },
      { type: "income", value: "注册礼包 2026-12-03 00:00 · 有效期至 12-28 12:00 +3000" },
      { value: "已领取 300 积分" }, { value: "领取积分" }, { value: "购买积分" },
    ] };
  const withoutBalance = scanFixture(fixture);
  assert.equal(withoutBalance.amount, null);
  assert.equal(withoutBalance.action, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(withoutBalance.expires)), [
    { day: "2026-12-09", time: "24:00", scope: "dailyGrant" },
  ]);
  const site = scanFixture({ ...fixture, items: [...fixture.items, { value: "可用积分 4,200" }] });
  assert.equal(site.amount, 4200);
  const result = await run("balance", [site], { screenshots: { monkeycode: "/temp/ignore.png" } });
  assert.deepEqual(result.activity.clicks, []);
  assert.equal(result.activity.screenshots, 0);
  assert.equal(result.result.results[0].amount, 4200);
});

test("balance review recognizes a labelled account field and flags conflicting totals", async () => {
  const fixture = { id: "coze", hostname: "www.coze.cn", mode: "scanBalance", items: [
    { value: "总积分", tagName: "DT" }, { value: "520 积分", tagName: "DD" },
    { value: "今日签到赠分", tagName: "DT" }, { value: "120 积分", tagName: "DD" },
  ] };
  assert.equal(scanFixture(fixture).amount, 520);
  const conflicting = scanFixture({ ...fixture, items: [...fixture.items, { value: "剩余总积分 560" }] });
  assert.equal(conflicting.amount, null);
  const checked = await run("balance", [conflicting]);
  assert.equal(checked.result.results[0].reason, "conflicting_totals");
  assert.equal(checked.result.results[0].status, "unknown");
});

test("a provider's dedicated balance URL is opened only for balance review", async () => {
  const omni = {
    id: "omnibiu", url: "https://www.omnibiu.com/", balanceUrl: "https://www.omnibiu.com/wallet",
    hosts: ["www.omnibiu.com"],
  };
  const setting = { platforms: [omni], tabs: [{ url: omni.url, label: "p1" }] };
  const balances = await run("balance", [{ amount: 60, source: "official" }], setting);
  const claims = await run("check", [receipt], setting);
  assert.deepEqual(balances.tabActions.navigated, [{ id: "existing-0", url: omni.balanceUrl }]);
  assert.deepEqual(claims.tabActions.navigated, [{ id: "existing-0", url: omni.url }]);
});

test("MonkeyCode adds both official available buckets and refuses an incomplete breakdown", () => {
  const wallet = { id: "monkeycode", hostname: "monkeycode-ai.com", mode: "scanBalance" };
  const long = { value: "长期积分", group: "长期积分 1,200 积分" };
  const daily = { value: "今日积分（凌晨自动清零）", group: "今日积分（凌晨自动清零） 100 积分" };
  assert.equal(scanFixture({ ...wallet, items: [long] }).amount, null);
  const snapshot = scanFixture({ ...wallet, items: [long, daily, { value: "今日已领取 100 积分" }] });
  assert.equal(snapshot.amount, 1300);
  assert.equal(snapshot.source, "breakdown");
});

test("Jiaotu only uses a same-day balance from a newest-first ledger", () => {
  const wallet = { id: "jiaotu", hostname: "www.jiaotuai.cn", mode: "scanBalance", body: "使用记录" };
  const header = ["时间", "新增", "使用", "剩余"];
  const latest = ["2026-12-03 12:30:00", "15", "", "45"];
  const earlier = ["2026-12-02 12:00:00", "15", "", "30"];
  const snapshot = scanFixture({ ...wallet, tables: [[header, latest, earlier]] });
  assert.equal(snapshot.amount, 45);
  assert.equal(snapshot.source, "ledger");
  assert.equal(scanFixture({ ...wallet, tables: [[header, earlier, latest]] }).amount, null);
});

test("site-specific controls recognize daily actions while distinct bonus and payment controls stay outside the flow", () => {
  const fixtures = [
    { id: "monkeycode", hostname: "monkeycode-ai.com", path: "/console/tasks", body: "签到领积分", value: "签到领积分" },
    { id: "wps", hostname: "lingxi.kdocs.cn", body: "每日签到与任务奖励\n立即签到", value: "立即签到" },
    { id: "mingjing", hostname: "mingjingai.com", body: "今日未签到\n立即签到（+10积分）", value: "立即签到（+10积分）" },
    { id: "omnibiu", hostname: "www.omnibiu.com", body: "签到", value: "签到", type: "entry" },
  ];
  for (const fixture of fixtures) {
    const scan = scanFixture({ ...fixture, items: [{ value: "立即购买" }, fixture] });
    assert.equal(scan.target.y, 110, fixture.id);
  }
  assert.equal(scanFixture({
    id: "wps", hostname: "lingxi.kdocs.cn", body: "每日签到与任务奖励\n立即购买",
    items: [{ value: "立即购买" }],
  }).target, undefined);
});

test("receipt matching uses dated evidence and handles daily and signup credits separately", () => {
  const raccoon = scanFixture({
    id: "raccoon", hostname: "www.xiaohuanxiong.com", body: "收入",
    items: [
      { type: "income", value: "每日积分发放\n2026-12-02 00:00 · 有效期至 12-08 24:00\n+300" },
      { type: "income", value: "新人注册礼包\n2026-12-03 14:24\n+3000" },
      { type: "income", value: "每日积分发放\n2026-12-03 00:00 · 有效期至 12-09 24:00\n+300" },
    ],
  });
  assert.equal(raccoon.status, "automatic");
  assert.equal(raccoon.amount, 300);
  assert.ok(raccoon.clip);
  const mingjing = scanFixture({
    id: "mingjing", hostname: "mingjingai.com", body: "今日已签到",
    items: [{ type: "record", value: "12-03\n+10积分\n普通" }],
  });
  assert.equal(mingjing.amount, 10);
  assert.equal(mingjing.status, "already");
});

test("Xiaoyunque verifies today's free points from the signed-in ledger", () => {
  const entry = (title, when, amount) => ({
    value: title + " " + when, type: "xiaoyunqueReceipt",
    details: {
      '[class*="pointsRecordTitle"]': title,
      '[class*="pointsRecordTime"]': when,
      '[class*="pointsRecordAmount"]': amount,
    },
  });
  const result = scanFixture({ id: "xiaoyunque", hostname: "www.xiaoyunque.com", path: "/home",
    items: [entry("每日免费积分", "12/02 09:18", "+60"), entry("新人免费积分", "12/03 08:21", "+200"),
      entry("每日免费积分", "12/03 09:18", "+60")] });
  assert.equal(result.status, "automatic");
  assert.equal(result.amount, 60);
});

test("Jiaotu counts the dated signup credit from the added column, rather than the remaining balance", () => {
  const result = scanFixture({ id: "jiaotu", hostname: "www.jiaotuai.cn", tables: [[
    ["时间", "新增", "使用", "剩余", "类型"],
    ["2026-12-02", "15", "", "35", "签到赠送"],
    ["2026-12-03", "", "2", "33", "使用"],
    ["2026-12-03", "15", "", "48", "签到赠送 有效期当日"],
  ]] });
  assert.equal(result.status, "automatic");
  assert.equal(result.amount, 15);
});

test("Jimeng dismisses a promotional overlay but leaves a sign-in form in place", () => {
  const site = { id: "jimeng", hostname: "jimeng.jianying.com" };
  const popup = (value) => scanFixture({ ...site,
    items: [{ type: "jimengPromo", value }, { type: "jimengClose", value: "关闭" }] });
  assert.equal(popup("新品活动").phase, "dismiss-promo");
  assert.equal(popup("扫码登录后体验新品活动").target, undefined);
});

test("Raccoon distinguishes its daily-reward entry, an unrelated claim, and a receipt", () => {
  const site = { id: "raccoon", hostname: "www.xiaohuanxiong.com" };
  assert.equal(scanFixture({ ...site, body: "领取每日积分" }).phase, "open-daily-reward");
  assert.equal(scanFixture({ ...site, body: "领取积分" }).target, undefined);
  assert.equal(scanFixture({ ...site, body: "每日积分已领取" }).status, "already");
});

test("a redirect or a public login link does not mark an existing session expired", () => {
  const redirected = scanFixture({
    id: "xiaoyunque", hostname: "redirect.example", allowedHost: "xyq.jianying.com", body: "",
  });
  assert.equal(redirected.status, "unknown");
  assert.match(redirected.detail, /跳出/);
  const publicPage = scanFixture({ id: "xiaoyunque", hostname: "xyq.jianying.com", body: "首页\n登录\n扫码登录" });
  assert.equal(publicPage.status, "unknown");
  assert.equal(publicPage.authEvidence, undefined);
});

test("an official login form or expiration notice can confirm that a login is needed", () => {
  for (const options of [
    { body: "密码登录\n账号", items: [{ value: "", type: "credential" }] },
    { body: "登录已过期" },
  ]) {
    const login = scanFixture({ id: "xiaoyunque", hostname: "xyq.jianying.com", ...options });
    assert.equal(login.status, "login");
    assert.equal(login.authEvidence, "official_login");
  }
});

test("MonkeyCode's login route and WPS's official account domain require sign-in", () => {
  const monkeycode = scanFixture({ id: "monkeycode", hostname: "monkeycode-ai.com", path: "/login" });
  const wps = scanFixture({ id: "wps", hostname: "account.wps.cn", allowedHost: "lingxi.kdocs.cn" });
  for (const login of [monkeycode, wps]) {
    assert.equal(login.status, "login");
    assert.equal(login.authEvidence, "official_login");
  }
});

test("the Mingjing login redirect and Omnibiu explicit login control identify gated pages", () => {
  const mingjing = { id: "mingjing", hostname: "mingjingai.com" };
  const login = scanFixture({ ...mingjing, path: "/web/user/login" });
  assert.equal(login.status, "login");
  assert.equal(login.authEvidence, "official_login");
  assert.equal(scanFixture({ ...mingjing, path: "/web/user/signin" }).status, "unknown");

  const omnibiu = {
    id: "omnibiu", hostname: "www.omnibiu.com",
    items: [{ value: "开始", label: "登录后创作" }],
  };
  const gated = scanFixture(omnibiu);
  assert.equal(gated.status, "login");
  assert.equal(gated.authEvidence, "official_login");
  const signedIn = scanFixture({
    ...omnibiu, items: [...omnibiu.items, { value: "签到", type: "entry" }],
  });
  assert.equal(signedIn.phase, "open-check-in");
});

test("the signed-in account UI confirms a session even if the reward path is unknown", () => {
  const session = scanFixture({
    id: "jiaotu", hostname: "www.jiaotuai.cn", body: "椒图积分\n退出登录",
    items: [{ value: "退出登录" }],
  });
  assert.equal(session.status, "unknown");
  assert.equal(session.sessionEvidence, "account_interface");
});
