/* Runs inside the Ego Browser SDK process. The caller prepends a serialized input. */
const spaceName = "AI 免费额度领取面板";
const resultPrefix = "CREDIT_COLLECTOR_RESULT ";
const announce = (value) => console.log(resultPrefix + JSON.stringify(value));
let task;

function scan({ id, day, hosts }) {
  if (location.protocol !== "https:" || !hosts.includes(location.hostname)) {
    if (id === "codearts" && location.protocol === "https:" && location.hostname === "auth.huaweicloud.com") {
      return { status: "login", authEvidence: "official_login", detail: "华为云码道转到华为云官方登录页。" };
    }
    if (id === "wps" && location.protocol === "https:" && location.hostname === "account.wps.cn") {
      return { status: "login", authEvidence: "official_login", detail: "WPS 灵犀转到金山办公官方登录页。" };
    }
    return { status: "unknown", detail: "页面跳出了已识别的官方入口，暂时无法判断账户是否需要重登。" };
  }
  const clean = (value) => (value || "").trim().replace(/\s+/g, " ");
  const visible = (node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.width > 0 && bounds.height > 0 &&
      !node.closest('[hidden],[aria-hidden="true"]') &&
      getComputedStyle(node).visibility !== "hidden";
  };
  const nodes = [...document.querySelectorAll("button,a,li,section,div,p,span,td,article,[role=button],[role=menuitem],[role=status],[title],[aria-label]")];
  const lines = [...new Set(nodes.filter((node) => node.children.length === 0 && visible(node))
    .flatMap((node) => (node.innerText || "").split("\n").map(clean))
    .filter((line) => line.length <= 155 &&
      /登录|签到|领取|积分|秒点|魔粒|验证|认证|任务|福利|余额|控制台|活动|工作台|账户/.test(line)))];
  const point = (element) => {
    if (!element || !visible(element) || element.disabled || element.getAttribute("aria-disabled") === "true") return null;
    const rect = element.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return hit && element.contains(hit) ? { x, y } : null;
  };
  const exact = (pattern, root = document, interactiveOnly = false) => {
    const matches = nodes.filter((element) => root.contains(element) && visible(element) &&
      [element.innerText, element.getAttribute("aria-label"), element.getAttribute("title")]
        .some((value) => pattern.test(clean(value))));
    const interactive = new Set(matches.map((element) =>
      element.closest('button,a,[role="button"],[role="menuitem"]')).filter(Boolean));
    const controls = interactive.size || interactiveOnly ? [...interactive] : matches.filter((element) =>
      !matches.some((other) => other !== element && element.contains(other)));
    const actions = controls.map(point).filter(Boolean);
    return actions.length === 1 ? actions[0] : null;
  };
  const contains = (pattern) => lines.some((line) => pattern.test(line));
  const crop = (element, relevant) => {
    if (!element || !visible(element)) return null;
    const content = clean(element.innerText);
    if (!content || content.length > 160 || !relevant.test(content)) return null;
    const r = element.getBoundingClientRect();
    const x = Math.ceil(r.left), y = Math.ceil(r.top);
    const width = Math.floor(r.right) - x, height = Math.floor(r.bottom) - y;
    if (x < 0 || y < 0 || width <= 0 || height <= 0 || width > 1100 || height > 260 ||
        x + width > innerWidth || y + height > innerHeight) return null;
    const center = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return center && element.contains(center) ? { x, y, width, height } : null;
  };
  const number = (text) => {
    const match = text?.match(/\+\s*(\d{1,6})|已领取\s*(\d{1,6})/);
    return match ? Number(match[1] || match[2]) : null;
  };
  const accountControls = {
    wps: "button.footer__points",
    raccoon: "button.account-card-points",
    xiaoyunque: 'button[class*="pointsBadgeButton-"]',
    miaoda: ".AppSidebar-quota",
  };
  const accountControl = accountControls[id] && [...document.querySelectorAll(accountControls[id])].find(visible);
  const signedIn = Boolean(accountControl || exact(/^退出登录$/));
  const sessionEvidence = signedIn ? "account_interface" : undefined;
  const action = (target, phase) => ({ status: phase === "claim" ? "ready" : "reading", target, phase, sessionEvidence });
  const result = (status, detail, amount = null, clip = null) => ({ status, detail, amount, clip, sessionEvidence });
  const loginTitle = /^(?:扫码登录|验证码登录|短信验证码登录|手机号登录|账号登录|密码登录|登录账号|欢迎登录|登录[ /·／]+注册)$/;
  const loginRequired = /^(?:请先登录|请重新登录|登录已失效|登录已过期|会话已失效|会话已过期)(?:[，。！!]|后(?:再|方可)(?:领取|查看|操作|签到))?$/;
  const loginControl = /^(?:登录|登录[ /·／]+注册|立即登录|去登录)$/;
  const signed = /^(已签到|今日已签到|今日已领|今日已领取|已签到，明天再来)$/;
  const confirmation = /^(签到成功|领取成功|签到成功[，,]\s*已领取\s*\d{1,6}\s*积分)$/;
  const dialogs = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')].filter(visible);
  const loginRequiredBySite = {
    raccoon: /^注册[ /／]+登录$/,
    jimeng: /^登录[，, ]开启创作$/,
    xiaoyunque: /^登录领积分$/,
    meoo: /^立即登录领取$/,
  };
  if (!signedIn && loginRequiredBySite[id] &&
      (contains(loginRequiredBySite[id]) || exact(loginRequiredBySite[id]))) {
    return { ...result("login", "官方页面明确要求登录后才能使用本入口。"), authEvidence: "official_login" };
  }
  if (contains(/^(请完成安全验证|请完成验证|请完成实名认证|滑动验证|账号存在风险|安全验证失败|使用云服务需要先进行实名认证)([，。].*)?$/)) {
    return result("verify", "平台要求完成验证，请从账户卡片打开官网。");
  }
  const [year, month, date] = day.split("-").map(Number);
  const isToday = (value) => {
    const fullDate = value.match(/\b(20\d{2})[-./年](\d{1,2})[-./月](\d{1,2})(?!\d)/);
    if (fullDate) return Number(fullDate[1]) === year && Number(fullDate[2]) === month && Number(fullDate[3]) === date;
    const short = value.match(/(?:^|[^\d])(\d{1,2})[月/-](\d{1,2})(?=日|\s|$)/);
    if (short) return Number(short[1]) === month && Number(short[2]) === date;
    return /^(?:今日|今天)(?:\s|\d)/.test(value);
  };
  const dailyNames = /(?:每日登录|每日签到|登录赠送|登录奖励|每日发放|每日积分发放|平台赠送|免费积分|签到赠送|签到奖励|每日赠送)/;
  const dailyProof = (selector) => {
    const proof = [...document.querySelectorAll(selector)].filter(visible).find((element) => {
      const value = clean(element.innerText);
      return value.length <= 155 && dailyNames.test(value) && !/注册|新人|新手|邀请|首登|过期|扣除/.test(value) &&
        isToday(value) && /\+\s*[0-9]{1,6}(?!\d)/.test(value);
    });
    return proof ? result("automatic", "官方明细有今天的每日发放记录。", number(clean(proof.innerText))) : null;
  };
  // 明细行结构各站差异很大，按“今天的每日发放 + 数量”取最内层容器，避免依赖具体 class。
  const textGrant = (pattern, { plus = true, detail, exclude } = {}) => {
    const rows = [...document.querySelectorAll("div,li,tr,td,p,span,article,section")].filter((node) => {
      const value = clean(node.innerText);
      if (!value || value.length > 220 || !pattern.test(value) || !isToday(value)) return false;
      if (exclude && exclude.test(value)) return false;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      return plus ? /\+\s*\d{1,6}/.test(value) : /\d{1,6}/.test(value);
    });
    const row = rows.find((node) => !rows.some((other) => other !== node && node.contains(other)));
    if (!row) return null;
    const value = clean(row.innerText);
    let amount = plus ? number(value) : null;
    if (!plus) {
      const stripped = value.replace(/\d{4}[-./年]\d{1,2}[-./月]\d{1,2}日?/g, " ")
        .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, " ");
      const numbers = [...stripped.matchAll(/(?<!\d)(\d{1,6})(?!\d)/g)].map((match) => Number(match[1]));
      amount = numbers.length ? numbers[numbers.length - 1] : null;
    }
    return amount == null ? null : result("automatic", detail, amount);
  };
  const ledgerRows = 'tr,[role="row"],[class*="record-item"],[class*="recordItem"],[class*="historyItem"],[class*="ledger-row"]';
  const todayPositive = (unit) => {
    const safe = new RegExp("^(?:今日已领取|今日领取成功|签到成功[，, ]*已领取|签到成功[，, ]*获得)\\s*([0-9]{1,6})\\s*(?:" + unit + ")$");
    const value = lines.find((line) => safe.test(line));
    if (!value) return null;
    return result("confirmed", "活动页面确认今日领取成功。", Number(value.match(safe)[1]));
  };

  if (id === "monkeycode") {
    if (/^\/login\/?$/.test(location.pathname)) {
      return { ...result("login", "MonkeyCode 控制台转到了官网登录页。"), authEvidence: "official_login" };
    }
    const found = lines.find((line) => /^签到成功[，,]\s*已领取\s*\d{1,6}\s*积分$/.test(line));
    if (found) {
      const element = nodes.findLast((node) => visible(node) && clean(node.innerText) === found);
      return result("confirmed", "签到成功，已核对积分奖励。", number(found), crop(element, confirmation));
    }
    // 钱包 → 积分账单里的当日签到发放行（如「每日签到奖励 100 点 2026-12-10 09:26:11 +100」）。
    const billGrant = textGrant(/每日签到奖励|签到奖励/, { detail: "积分账单显示今天的每日签到奖励。" });
    if (billGrant) return { ...billGrant, status: "confirmed" };
    // 钱包 → 获得积分面板里的「今日已签到」（今天已完成，数量以账单为准，此处无账单时留空）。
    if (contains(/^今日已签到$/) || contains(/你今天已经完成签到/)) {
      return result("already", "官方钱包显示今日已签到。");
    }
    if (contains(signed)) return result("already", "官方页面显示今日已签到。");
    const guide = dialogs.find((dialog) => /二维码|扫码/.test(dialog.innerText) && !/登录账号|验证码登录|手机登录/.test(dialog.innerText));
    if (guide) {
      const close = [...guide.querySelectorAll("button")].find((button) =>
        [button.getAttribute("aria-label"), button.title, clean(button.innerText), clean(button.textContent)]
          .some((value) => /^(close|关闭|我知道了)$/i.test(value || "")));
      const target = point(close);
      if (target) return action(target, "dismiss");
    }
    // Checking and claiming share the same hit test. Only processPage may submit.
    const target = exact(/^签到领积分(?:\s*\+\s*\d{1,5})?$/) || exact(/^每日签到$/, document, true);
    if (target) return action(target, "claim");
    // Missing navigation is not a receipt. Look for today's official wallet entry.
    if (location.pathname.startsWith("/console")) {
      const ledger = exact(/^积分账单$/, document, true);
      if (ledger) return action(ledger, "ledger");
      const earn = exact(/^获得积分$/, document, true);
      if (earn) return action(earn, "wallet");
      const quota = exact(/^今日额度\s*\d+$/);
      if (quota) return action(quota, "quota");
    }
    if (location.pathname.startsWith("/console") && contains(/^(开发任务|任务列表|新建任务|模型定价|任务|获取积分)$/)) {
      return result("unknown", "已进入控制台，未找到可确认的今日签到记录或领取按钮。");
    }
  }

  if (id === "wps") {
    const inTasks = contains(/^每日签到与任务奖励$/);
    if (inTasks && contains(signed)) {
      const proof = nodes.findLast((node) => {
        const value = clean(node.innerText);
        return visible(node) && /^\+\s*\d{1,5}(?:\s*智点)?\s+已签到$/.test(value);
      });
      return result("already", "任务中心显示已签到。", number(clean(proof?.innerText)),
        crop(proof, /^\+\s*\d{1,5}(?:\s*智点)?\s+已签到$/));
    }
    if (inTasks) {
      const target = exact(/^立即签到$/);
      if (target) return action(target, "claim");
      return result("unknown", "已打开任务中心，签到按钮或状态无法确认。");
    }
    const tasks = exact(/^任务中心$/);
    if (tasks) return action(tasks, "tasks");
    const target = point(document.querySelector("button.footer__points")) || exact(/^个人可用智点[：:]\s*\d{1,6}$/);
    if (target) return action(target, "balance");
    const login = !signedIn && exact(/^登录$/, document, true);
    if (login) return action(login, "open-login");
  }

  if (id === "mingjing") {
    if (/(?:^|\/)login(?:\/|$)/i.test(location.pathname)) {
      return { ...result("login", "明镜 AI 的签到入口跳转到了官网登录页。"), authEvidence: "official_login" };
    }
    if (contains(/^今日已签到$/)) {
      const localDay = day.slice(5);
      const proofs = [...document.querySelectorAll(".record-card")].filter(visible);
      const proof = proofs.find((node) => clean(node.innerText).startsWith(localDay + " ") &&
        clean(node.innerText).includes("+"));
      return result("already", "每日签到页显示今日已签到。", number(clean(proof?.innerText)),
        crop(proof, /^\d{2}-\d{2}\s+\+\s*\d{1,5}\s*积分(?:\s+(普通|连续))?$/));
    }
    if (contains(/^今日未签到$/)) {
      const target = exact(/^立即签到(?:\s*[（(]\s*\+\s*\d{1,5}\s*积分\s*[）)])?$/);
      if (target) return action(target, "claim");
      const closeNotice = exact(/^今日关闭$/, document, true);
      if (closeNotice) return action(closeNotice, "dismiss-announcement");
      return result("unknown", "今天未签到，尚未定位到官方免费领取按钮。");
    }
  }

  if (id === "omnibiu") {
    // 首页系统公告里也写着「每日签到30积分」，先把它排除，否则会误判成签到弹窗。
    const dialog = dialogs.find((node) => /签到/.test(node.innerText) &&
      !/系统公告|群公告|平台更新|欢迎加入/.test(node.innerText));
    if (dialog && /已签到，明天再来|今日已领取|签到成功/.test(dialog.innerText)) {
      const receipt = dialog.innerText.split("\n").map(clean).find((line) => /^今日已领取\s*\d{1,6}\s*积分$/.test(line));
      const element = receipt && nodes.findLast((node) => dialog.contains(node) && clean(node.innerText) === receipt);
      return result("already", "每日签到弹窗显示今天已领取。", number(receipt),
        crop(element, /^今日已领取\s*\d{1,6}\s*积分$/));
    }
    const entry = [...document.querySelectorAll('button[class*="daily-check-in"][class*="entry"]')].find(visible);
    if (entry && signed.test(clean(entry.innerText))) {
      const target = point(entry);
      return target ? action(target, "receipt") : result("already", "签到入口显示今天已完成。");
    }
    // 弹窗有入场动画：打开后立刻点会落在遮罩上，反而把弹窗关掉。
    // 把首次看到弹窗的时刻记在 DOM 上（scan 每次都是新函数实例，闭包不跨次），
    // 等动效结束（≥700ms）再点领取按钮。
    const stamp = (value) => {
      try {
        if (!document.documentElement) return null;
        if (value === undefined) return document.documentElement.getAttribute("data-acc-checkin-at");
        document.documentElement.setAttribute("data-acc-checkin-at", value);
      } catch { /* 无 documentElement 的测试环境不做等待。 */ }
      return null;
    };
    if (!dialog) stamp("");
    if (dialog) {
      const mark = stamp();
      const now = Date.now();
      if (!mark || !Number.isFinite(Number(mark)) || Number(mark) > now || now - Number(mark) < 700) {
        if (!mark || !Number.isFinite(Number(mark)) || Number(mark) > now) stamp(String(now));
        return result("unknown", "比优签到弹窗正在打开，等待动效结束后领取。");
      }
      const claim = /^(?:立即签到|签到|今日签到|领取今日积分|签到领积分|签到领取\s*\d{1,5}\s*积分)$/;
      const target = exact(claim, dialog);
      if (target) return action(target, "claim");
      const disabled = [...dialog.querySelectorAll('button,[role="button"]')].some((button) =>
        visible(button) && claim.test(clean(button.innerText)) &&
        (button.disabled || button.getAttribute("aria-disabled") === "true"));
      if (disabled) return result("unknown", "比优签到弹窗的领取按钮当前不可点击，暂无当日回执。");
      return result("unknown", "签到弹窗没有可确认的领取按钮。");
    }
    if (entry && /^(签到|每日签到|签到领积分|立即签到)$/.test(clean(entry.innerText))) {
      const target = point(entry);
      if (target) return action(target, "open-check-in");
    }
    if (!entry && !signedIn && nodes.some((node) => visible(node) &&
        [node.innerText, node.getAttribute("aria-label"), node.getAttribute("title")]
          .some((value) => clean(value) === "登录后创作"))) {
      return { ...result("login", "比优创作页明确提示登录后创作，未显示每日签到入口。"), authEvidence: "official_login" };
    }
  }

  if (id === "raccoon") {
    if (contains(/^(?:请完成滑块验证|请拖动滑块完成验证|拖动滑块完成验证)(?:[。！])?$/)) {
      return result("verify", "商汤小浣熊要求完成验证，请在官网处理。");
    }
    const proof = [...document.querySelectorAll("div.border-b.border-background-soft")].find((node) => {
      const value = clean(node.innerText);
      return visible(node) && value.includes("每日积分发放") && value.includes(day) && /\+\s*\d/.test(value);
    });
    if (proof) {
      return result("automatic", "积分收入明细有今天的每日积分发放。", number(clean(proof.innerText)),
        crop(proof, /^每日积分发放\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?:\s*·\s*有效期至\s*\d{2}-\d{2}\s+\d{2}:\d{2})?\s+\+\s*\d{1,6}$/));
    }
    const textProof = textGrant(/每日积分发放/, { detail: "官方积分明细有今天的每日积分发放。" });
    if (textProof) return textProof;
    if (contains(/^每日积分已领取$/)) return result("already", "官方积分明细显示今日每日积分已领取。");
    const reward = dialogs.find((dialog) => /每日积分|每日赠送积分/.test(dialog.innerText));
    if (reward) {
      const target = exact(/^领取积分$/, reward);
      if (target) return action(target, "claim");
    }
    const embeddedGift = [...document.querySelectorAll('button,[role="button"]')].filter((button) => {
      if (clean(button.innerText) !== "领取积分" || !point(button)) return false;
      for (let parent = button.parentElement, depth = 0; parent && depth < 7; parent = parent.parentElement, depth++) {
        const text = clean(parent.innerText);
        if (text.length > 300) break;
        if (/今日积分|每日(?:赠送)?积分/.test(text) && /领取后|有效期/.test(text) &&
            !/购买|充值|续费|订阅|付费领取|支付/.test(text)) return true;
      }
      return false;
    });
    if (embeddedGift.length === 1) return action(point(embeddedGift[0]), "claim");
    const dailyEntry = exact(/^领取每日积分$/);
    if (dailyEntry) return action(dailyEntry, "open-daily-reward");
    const income = exact(/^收入$/);
    if (income) return action(income, "income");
    const resources = exact(/^资源用量$/, document, true);
    if (resources) return action(resources, "open-resource-usage");
    const detail = exact(/^积分明细$/, document, true);
    if (detail) return action(detail, "detail");
    const target = point(document.querySelector("button.account-card-points"));
    if (target) return action(target, "balance");
    if (contains(/^(积分明细|没有更多|暂无记录)$/)) return result("unknown", "尚未确认今天的每日积分领取。");
  }

  if (id === "jimeng") {
    const proof = dailyProof(ledgerRows + ',[class*="creditDetail"][class*="item"],[class*="bill-item"]');
    if (proof) return proof;
    const textProof = textGrant(/每日免费积分/, { detail: "官方积分详情有今天的每日免费积分。" });
    if (textProof) return textProof;
    const promo = [...document.querySelectorAll(".lv-modal")].filter(visible).find((dialog) =>
      /活动|新品|全新|福利|限时|体验|模型/.test(dialog.innerText) &&
      !/验证码|扫码登录|请先登录|密码登录|安全验证|协议|授权|同意/.test(dialog.innerText));
    const close = promo?.querySelector('.lv-modal-close-icon,.lv-modal-close-btn,[aria-label="关闭"],[title="关闭"]');
    const dismiss = close && point(close.closest('button,[role="button"],.lv-modal-close-btn,.lv-modal-close') || close);
    if (dismiss) return action(dismiss, "dismiss-promo");
    const detail = [...document.querySelectorAll('button[class*="balance-row-"]')]
      .find((button) => visible(button) && clean(button.innerText).replace(/\s/g, "").includes("积分余额"));
    const balance = point(detail) || exact(/^(积分详情|积分明细|积分记录)$/);
    if (balance) return action(balance, "detail");
    const menu = [...document.querySelectorAll(
      '[class*="credit-amount-container"],[class*="compact-credit-display-anchor"],[class*="personal-credit-action"]',
    )].map(point).find(Boolean);
    if (menu) return action(menu, "balance");
  }

  if (id === "xiaoyunque") {
    const rows = [...document.querySelectorAll('[class*="pointsRecordItem"]')].filter(visible);
    for (const row of rows) {
      const name = clean(row.querySelector('[class*="pointsRecordTitle"]')?.innerText);
      const when = clean(row.querySelector('[class*="pointsRecordTime"]')?.innerText);
      const amount = clean(row.querySelector('[class*="pointsRecordAmount"]')?.innerText).match(/^\+?\s*(\d{1,6})(?:\s*积分)?$/);
      if (dailyNames.test(name) && !/新人|注册|首登|邀请|过期|扣除/.test(name) && isToday(when) && amount) {
        return result("automatic", "积分记录显示今天的每日登录福利。", Number(amount[1]));
      }
    }
    const detail = exact(/^(?:查看积分明细|积分明细|积分记录)$/);
    if (detail) return action(detail, "detail");
    const menu = accountControl?.getAttribute("aria-expanded") !== "true" && point(accountControl);
    if (menu) return action(menu, "balance");
  }

  if (id === "pai" || id === "universe") {
    const proof = todayPositive("积分|分") || dailyProof(ledgerRows);
    if (proof) return proof;
    const rewardDialog = dialogs.find((node) => /每日登录|每日签到|今日签到/.test(node.innerText));
    if (rewardDialog) {
      if (/今日已签到|已签到，明[日天]再来|今日已领取/.test(rewardDialog.innerText)) {
        return result("already", "活动页面显示今天已领取。");
      }
      const button = exact(/^(领取今日积分|领取每日积分|领取每日登录奖励|立即签到|今日签到)$/, rewardDialog);
      if (button) return action(button, "claim");
    }
    if (id === "universe" && contains(/^(今日已签到|今日已签)$/)) {
      return result("already", "工作台显示今天已签到。");
    }
    const button = id === "pai" ? exact(/^(领取积分|每日签到)$/) : exact(/^签到领\s*5\s*分$/);
    if (button) return action(button, "entry");
  }

  if (id === "miaoda") {
    if (/(?:^|\/)(?:login|signin|sign-in)(?:\/|$)/i.test(location.pathname)) {
      return { ...result("login", "百度秒哒转到了官网登录页。"), authEvidence: "official_login" };
    }
    const proof = dailyProof(ledgerRows);
    if (proof) return proof;
    const detail = exact(/^秒点详情$/);
    if (detail) return action(detail, "detail");
    const menu = point(document.querySelector(".AppSidebar-quota")) || exact(/^个人免费版$/);
    if (menu) return action(menu, "balance");
    const login = !signedIn && exact(/^登录$/, document, true);
    if (login) return action(login, "open-login");
  }

  if (id === "modelscope") {
    const proof = dailyProof(ledgerRows);
    if (proof) return proof;
    const textProof = textGrant(/每日发放/, { plus: false, detail: "官方发放记录有今天的每日发放。" });
    if (textProof) return textProof;
    const tab = exact(/^发放记录$/);
    if (tab && !contains(/^(发放时间|暂无发放记录|暂无记录)$/)) return action(tab, "detail");
    if (contains(/为保障账号正常使用，请完善个人信息.*验证邮箱/)) {
      return result("verify", "此账号需完善资料并验证邮箱才能使用魔粒。");
    }
  }

  if (id === "jiaotu") {
    if (contains(/^验证码登录$/) && contains(/^(获取|发送)验证码$/)) {
      return { ...result("login", "椒图工作台显示官方验证码登录表单。"), authEvidence: "official_login" };
    }
    const proof = dailyProof(ledgerRows);
    if (proof) return proof;
    for (const table of document.querySelectorAll("table")) {
      if (!visible(table)) continue;
      const [header, ...rows] = [...table.rows];
      const column = [...(header?.cells || [])].findIndex((cell) => clean(cell.innerText) === "新增");
      if (column < 0) continue;
      for (const row of rows) {
        if (!visible(row)) continue;
        const cells = [...row.cells].map((cell) => clean(cell.innerText));
        const amount = cells[column]?.match(/^[+＋]?\s*(\d{1,6})(?:\s*花椒粒)?$/);
        const signup = cells.some((cell) => /^签到赠送/.test(cell) && !/撤销|退回|冲正/.test(cell));
        if (amount && Number(amount[1]) > 0 && signup && cells.some(isToday)) {
          return result("automatic", "椒图使用记录显示今天有签到赠送。", Number(amount[1]));
        }
      }
    }
    const target = exact(/^(每日签到|立即签到|签到领花椒粒)$/);
    if (target) return action(target, "claim");
    const detail = exact(/^(使用记录|积分明细|积分记录|花椒粒记录)$/);
    if (detail) return action(detail, "detail");
    const avatar = [...document.querySelectorAll(".i-avatar")].map(point).find(Boolean);
    if (avatar && !contains(/^椒图积分$/)) return action(avatar, "balance");
    if (contains(/^椒图积分$/)) return result("unknown", "已打开账户积分，未找到可确认的今日发放记录。");
    const login = exact(/^登录$/, document, true);
    if (login) return action(login, "open-login");
  }

  if (id === "codearts") {
    const proof = todayPositive("积分") || dailyProof(ledgerRows);
    if (proof) return proof;
    if (contains(/^(今日已领取|今日已领|今日已签到)$/)) return result("already", "福利页面显示今天已领取。");
    if (contains(/^活动福利$/)) {
      const target = exact(/^每日领取$/);
      if (target) return action(target, "claim");
    }
    if (contains(/需.{0,12}实名认证|未实名认证|完成实名认证/)) {
      return result("verify", "华为云提示需要实名认证，请在官网处理。");
    }
    const avatar = point(document.querySelector(".dv-avatar"));
    if (avatar) return action(avatar, "balance");
    const info = exact(/^活动福利$/);
    if (info) return action(info, "detail");
  }

  if (id === "coze") {
    // 扣子把每日登录积分放在“获取明细”页签里，先切页签再读行。
    const textProof = textGrant(/每日登录/, { plus: false, detail: "官方获取明细有今天的每日登录积分。" });
    if (textProof) return textProof;
    const grantTab = exact(/^获取明细$/);
    if (grantTab) return action(grantTab, "detail");
  }

  if (id === "coze" || id === "meoo") {
    const proof = dailyProof(ledgerRows);
    if (proof) return proof;
    const detail = id === "coze" ? exact(/^(积分管理|积分明细|总积分)$/) : exact(/^(积分明细|积分记录|使用量|订阅与用量)$/);
    if (detail) return action(detail, "detail");
    if (id === "coze") {
      const entry = exact(/^订阅管理$/) || exact(/^积分剩余\s*\d{1,3}%$/);
      if (entry) return action(entry, "balance");
    } else {
      const entry = point(document.querySelector('button[aria-label="账户菜单"]')) ||
        exact(/^(账户设置|设置)$/);
      if (entry) return action(entry, "balance");
    }
  }

  const accountArea = contains(/^(退出登录|个人账户|我的积分|个人免费版|活动福利|积分管理)$/);
  const credential = [...document.querySelectorAll('input[type="password"],input[autocomplete="one-time-code"]')].some(visible);
  const authDialog = dialogs.some((dialog) => {
    const labels = dialog.innerText.split("\n").map(clean);
    return labels.some((line) => loginTitle.test(line)) &&
      (labels.some((line) => /^(?:请使用.{1,25}扫码|打开.{1,25}扫一扫|获取验证码|发送验证码)$/.test(line)) ||
        dialog.querySelectorAll('input[type="password"],input[autocomplete="one-time-code"]').length > 0);
  });
  const needsLogin = !accountArea && ((credential && (contains(loginTitle) || contains(loginControl))) ||
    contains(loginRequired) || authDialog);
  if (needsLogin) {
    return { ...result("login", "官网显示登录验证或会话过期提示，请在官方页面继续。"), authEvidence: "official_login" };
  }
  if (contains(loginControl) || contains(loginTitle)) {
    return result("unknown", "当前页有登录入口，但未确认会话失效。可先打开官网检查现有会话。");
  }
  return result("unknown", "未识别到领取界面或到账记录，请打开官网核对。");
}

function scanBalance({ id, hosts, day, used }) {
  if (location.protocol !== "https:" || !hosts.includes(location.hostname)) return { official: false };
  const clean = (value) => (value || "").trim().replace(/\s+/g, " ");
  const visible = (node) => {
    const bounds = node.getBoundingClientRect();
    return bounds.width > 0 && bounds.height > 0 && getComputedStyle(node).visibility !== "hidden" &&
      !node.closest('[hidden],[aria-hidden="true"]');
  };
  const nodes = [...document.querySelectorAll('button,a,span,div,p,tr,th,td,dt,dd,li,strong,b,small,h2,h3,[role="button"],[role="menuitem"],[role="row"],[aria-label],[title]')];
  const leaves = nodes.filter((node) => !node.children.length && visible(node));
  const valueOf = (node) => clean(node?.innerText);
  const unit = "(?:积分|智点|秒点|花椒粒|Credits?)";
  const number = "((?:[0-9]{1,3}(?:[,，][0-9]{3})+|[0-9]{1,9})(?:\\.[0-9]{1,2})?)";
  const numeric = (match) => match ? Number(match[1].replace(/[,，]/g, "")) : null;
  const count = (value) => numeric(value.match(new RegExp("^" + number + "\\s*" + unit + "?$", "i")));
  const labelSource = "(?:当前(?:可用)?(?:余额|积分|智点|秒点|花椒粒|点数)|(?:个人|账户)可用(?:智点|积分|秒点)|(?:可用|剩余|剩余总)(?:的)?(?:余额|积分|智点|秒点|花椒粒|点数)|(?:积分|智点|秒点|花椒粒)(?:余额|总余额|剩余|可用|余量)|(?:总|账户)(?:积分|智点|秒点|花椒粒)|椒图积分)";
  const label = new RegExp("^" + labelSource + "[：:]?$");
  const qualified = new RegExp("^(?:" + labelSource + "\\s*[：:]?\\s*" + number +
    "\\s*" + unit + "?|" + number + "\\s*" + unit + "?\\s*" + labelSource + ")$", "i");
  const selected = new Set();
  for (const node of nodes) {
    const value = valueOf(node);
    if (value.length > 65 || !visible(node)) continue;
    const match = value.length <= 65 && value.match(qualified);
    if (match) selected.add(numeric([null, match[1] || match[2]]));
    for (const attribute of ["aria-label", "title"]) {
      const description = clean(node.getAttribute(attribute));
      const annotated = description.match(qualified);
      if (annotated) selected.add(numeric([null, annotated[1] || annotated[2]]));
    }
    if (!label.test(value)) continue;
    const sibling = node.nextElementSibling;
    const labelledValue = sibling &&
      ((node.tagName === "DT" && sibling.tagName === "DD") ||
        (node.tagName === "TH" && sibling.tagName === "TD" && node.parentElement.cells?.length === 2));
    if (labelledValue && visible(sibling)) {
      const amount = count(valueOf(sibling));
      if (amount !== null) selected.add(amount);
    }
    for (const container of [node.parentElement, node.parentElement?.parentElement]) {
      if (!container || container.children.length > 4 || !visible(container)) continue;
      const combined = valueOf(container).match(qualified);
      if (!combined) continue;
      selected.add(numeric([null, combined[1] || combined[2]]));
      break;
    }
  }
  const labelledSummaries = { coze: /^(?:总积分|剩余总积分)$/, mingjing: /^我的积分$/ };
  if (labelledSummaries[id]) {
    for (const node of leaves.filter((item) => labelledSummaries[id].test(valueOf(item)))) {
      const field = node.nextElementSibling;
      if (!field || !visible(field) || node.closest('a,button,[role="button"]')) continue;
      const value = count(valueOf(field));
      if (value !== null) selected.add(value);
    }
  }
  const knownControl = {
    monkeycode: '[data-sidebar="footer"] .bg-brand-muted.tabular-nums,[data-slot="sidebar-footer"] .bg-brand-muted.tabular-nums',
    omnibiu: 'a[aria-label="查看积分钱包"][href="/wallet"] > span:not([aria-hidden="true"])',
    wps: "button.footer__points",
    raccoon: "button.account-card-points",
    xiaoyunque: 'button[class*="pointsBadgeButton-"]',
    jimeng: '[class*="credit-amount-container"],[class*="compact-credit-display-anchor"],button[class*="balance-row-"]',
  };
  const control = knownControl[id] ? nodes.filter((node) => node.matches(knownControl[id]) && visible(node)) : [];
  const controlAmounts = new Set(control.map((node) => {
    const value = valueOf(node);
    const subvalue = id === "xiaoyunque" && valueOf(node.querySelector('[class*="pointsBadgeValue"]'));
    return count(value) ?? (subvalue ? count(subvalue) : null);
  }).filter((amount) => amount != null));
  if (id === "xiaoyunque") {
    for (const node of leaves.filter((leaf) => leaf.matches('[class*="pointsPanelLabel"]'))) {
      if (!/^(?:积分|积分余额|可用积分|总积分|剩余积分)$/.test(valueOf(node))) continue;
      const value = node.parentElement?.querySelector('[class*="pointsPanelValue"]');
      if (!value || !visible(value)) continue;
      const total = count(valueOf(value));
      if (total !== null) selected.add(total);
    }
  }
  if (id === "miaoda") {
    const quota = document.querySelector(".AppSidebar-quota");
    if (quota && visible(quota)) {
      const figures = new Set([...quota.querySelectorAll("span,strong,b,div")]
        .filter((item) => !item.children.length && visible(item)).map((item) => count(valueOf(item)))
        .filter((value) => value !== null));
      if (figures.size === 1) controlAmounts.add([...figures][0]);
    }
    for (const node of leaves) {
      const qualifiedQuota = valueOf(node).match(new RegExp("^(?:可用|剩余)\\s*[：:]?\\s*" + number + "\\s*秒点$"));
      if (qualifiedQuota) selected.add(numeric(qualifiedQuota));
    }
  }
  let amount = selected.size === 1 ? [...selected][0] :
    selected.size === 0 && controlAmounts.size === 1 ? [...controlAmounts][0] : null;
  let source = amount === null ? undefined : "official";
  if (amount === null && selected.size === 0 && id === "monkeycode") {
    const readBucket = (name) => {
      const exactName = new RegExp("^" + name + "$");
      const values = new Set();
      for (const node of leaves.filter((item) => exactName.test(valueOf(item)))) {
        for (const container of [node.parentElement, node.parentElement?.parentElement]) {
          if (!container || !visible(container)) continue;
          const field = valueOf(node);
          const line = valueOf(container);
          const candidate = line.startsWith(field) ? line.slice(field.length).trim().replace(/^[：:]\s*/, "") :
            line.endsWith(field) ? line.slice(0, -field.length).trim() : "";
          const value = count(candidate);
          if (value !== null) { values.add(value); break; }
        }
      }
      return values.size === 1 ? [...values][0] : null;
    };
    const longTerm = readBucket("长期积分");
    const today = readBucket("今日积分(?:[（(]凌晨自动清零[）)])?");
    if (longTerm !== null && today !== null) {
      amount = Math.round((longTerm + today) * 100) / 100;
      source = "breakdown";
    }
  }
  if (amount === null && selected.size === 0 && id === "jiaotu" && leaves.some((node) => valueOf(node) === "使用记录")) {
    const otherPage = [...document.querySelectorAll('[aria-current="page"]')].some((node) =>
      visible(node) && /^[2-9]\d*$|^[1-9]\d+$/.test(valueOf(node)));
    if (!otherPage) {
      const totals = new Set();
      for (const table of document.querySelectorAll("table")) {
        if (!visible(table)) continue;
        const [header, ...rows] = [...table.rows];
        const columns = [...(header?.cells || [])].map(valueOf);
        const remaining = columns.indexOf("剩余");
        const when = columns.findIndex((column) => /^(?:时间|变动时间|操作时间|记录时间|创建时间)$/.test(column));
        if (remaining < 0 || when < 0 || !columns.includes("新增")) continue;
        const ordered = rows.filter(visible).map((row) => valueOf(row.cells[when]));
        if (ordered.length < 2 || !ordered[0].startsWith(day + " ") ||
            !ordered.every((item) => /^20\d{2}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/.test(item)) ||
            ordered.some((item, index) => index && item > ordered[index - 1])) continue;
        const value = count(valueOf(rows.find(visible).cells[remaining]));
        if (value !== null) totals.add(value);
      }
      if (totals.size === 1) { amount = [...totals][0]; source = "ledger"; }
    }
  }
  const explicitDate = /^(?:有效期(?:至|截止至)|到期(?:时间|日期)?|过期时间|失效时间|将于|即将到期)\s*[：:]?\s*(?:(20\d{2})[-/.年])?(\d{1,2})[-/.月](\d{1,2})(?:日)?(?:[ T]+(\d{1,2}):(\d{2})(?::\d{2})?)?(?:\s*(?:到期|过期|失效))?(?=$|\s|[，。·+])/;
  const dates = new Map();
  const addDate = (value, scope, referenceDay = day, remaining = null) => {
    const match = value.match(explicitDate);
    if (!match) return;
    const [, fullYear, month, date, hour, minutes] = match;
    let year = Number(fullYear || referenceDay.slice(0, 4));
    const monthDay = month.padStart(2, "0") + "-" + date.padStart(2, "0");
    if (!fullYear && referenceDay.slice(5, 7) === "12" && Number(month) === 1) year += 1;
    const dueDay = year + "-" + monthDay;
    const parsed = new Date(dueDay + "T00:00:00Z");
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dueDay || dueDay < day ||
        (hour && (Number(hour) > 24 || Number(minutes) > 59 || (Number(hour) === 24 && Number(minutes) !== 0)))) return;
    const time = hour ? hour.padStart(2, "0") + ":" + minutes : null;
    const key = scope + dueDay + time + (remaining ?? "");
    dates.set(key, { day: dueDay, time, scope, ...(remaining === null ? {} : { amount: remaining }) });
  };
  const ledger = 'tr,[role="row"],[class*="pointsRecordItem"],[class*="ledger-row"],div.border-b.border-background-soft';
  for (const node of nodes.filter((item) => item.matches(ledger) && visible(item))) {
    const row = valueOf(node);
    if (row.length > 180 || !/每日积分发放|每日免费积分|每日(?:签到|登录)赠送|签到赠送/.test(row) ||
        /已失效|已过期|扣除|消耗|撤销/.test(row)) continue;
    const grantDay = row.match(/\b20\d{2}-\d{2}-\d{2}\b/)?.[0];
    const expiry = row.search(/有效期至|到期时间|过期时间|失效时间/);
    if (grantDay && expiry > 0) addDate(row.slice(expiry), "dailyGrant", grantDay);
  }
  for (const node of leaves) {
    if (!/^(?:即将到期|剩余积分到期|剩余智点到期|[\d,.]+\s*(?:积分|智点|秒点|花椒粒)\s*将于)/.test(valueOf(node))) continue;
    for (const value of [valueOf(node), valueOf(node.parentElement)]) {
      if (value.length > 110) continue;
      const expiry = value.search(/有效期至|到期时间|过期时间|失效时间|将于|即将到期/);
      const quantity = value.match(new RegExp("^" + number + "\\s*" + unit + "\\s*将于"));
      if (expiry >= 0) addDate(value.slice(expiry), "upcoming", day, numeric(quantity));
    }
  }
  const point = (node) => {
    if (!node || node.disabled || node.getAttribute("aria-disabled") === "true" || !visible(node)) return null;
    const rect = node.getBoundingClientRect();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return hit && node.contains(hit) ? { x, y } : null;
  };
  const exact = (pattern) => {
    const matches = new Set(nodes.filter((node) => pattern.test(valueOf(node)) ||
      pattern.test(clean(node.getAttribute("aria-label"))) || pattern.test(clean(node.title)))
      .map((node) => node.closest('button,a,[role="button"],[role="menuitem"]') || node));
    const targets = [...matches].filter((node) => ![...matches].some((other) => node !== other && node.contains(other)))
      .map(point).filter(Boolean);
    return targets.length === 1 ? targets[0] : null;
  };
  const specific = {
    monkeycode: [["mine", /^(?:我的积分|积分管理|积分明细)$/], ["drop", /^(?:账户菜单|个人中心|我的账户)$/]],
    wps: [["mine", /^个人可用智点(?:[：:]\s*[\d,]+)?$/]],
    mingjing: [["close", /^今日关闭$/], ["mine", /^(?:我的积分|积分明细|积分余额)$/], ["account", /^个人中心$/]],
    omnibiu: [["mine", /^(?:积分中心|积分明细|我的积分|积分余额)$/], ["account", /^(?:个人中心|账号菜单|账户菜单|用户菜单|账号管理|我的资产)$/]],
    raccoon: [["usage", /^资源用量$/], ["ledger", /^积分明细$/], ["income", /^收入$/]],
    jimeng: [["ledger", /^(?:积分详情|积分明细|积分记录)$/]],
    xiaoyunque: [["ledger", /^(?:查看积分明细|积分明细|积分记录)$/]],
    jiaotu: [["ledger", /^(?:使用记录|积分明细|积分记录|花椒粒记录)$/], ["mine", /^椒图积分$/]],
    miaoda: [["ledger", /^秒点详情$/], ["mine", /^个人免费版$/]],
    coze: [["ledger", /^(?:积分管理|积分明细|总积分)$/], ["mine", /^(?:订阅管理|(?:积分(?:剩余|余量)|剩余积分)\s*[：:]?\s*\d{1,3}(?:\.\d+)?%)$/],
      ["account", /^(?:个人中心|个人账户|账户菜单)$/]],
  };
  const selectors = {
    jiaotu: ".i-avatar",
    miaoda: ".AppSidebar-quota",
    jimeng: '[class*="credit-amount-container"],[class*="compact-credit-display-anchor"],[class*="personal-credit-action"]',
  };
  const choices = (specific[id] || []).map(([key, pattern]) => [key, () => exact(pattern)]);
  if (id === "omnibiu") {
    choices.unshift(["dismiss", () => {
      const announcement = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')]
        .find((node) => visible(node) && /系统公告|平台更新与通知/.test(valueOf(node)) &&
          !/验证码|扫码登录|同意协议|授权登录/.test(valueOf(node)));
      const button = announcement && [...announcement.querySelectorAll("button")].find((node) =>
        [node.getAttribute("aria-label"), node.getAttribute("title"), valueOf(node)]
          .some((text) => /^(?:关闭|关闭公告|我知道了|Close)$/.test(clean(text))));
      return point(button);
    }]);
    choices.push(["profile", () => {
      const targets = [...document.querySelectorAll(
        'button[class*="user-menu-trigger"],button[class*="account-menu-trigger"],button[aria-label="打开个人菜单"]',
      )].map(point).filter(Boolean);
      return targets.length === 1 ? targets[0] : null;
    }]);
  }
  if (id === "monkeycode") {
    choices.push(["wallet", () => {
      if (!/^\/console(?:\/|$)/.test(location.pathname)) return null;
      const candidates = new Set();
      for (const badge of document.querySelectorAll('[data-sidebar="footer"] button[aria-haspopup="dialog"] .bg-brand-muted.tabular-nums,' +
          '[data-slot="sidebar-footer"] button[aria-haspopup="dialog"] .bg-brand-muted.tabular-nums')) {
        if (visible(badge) && count(valueOf(badge)) !== null) candidates.add(badge.closest('button[aria-haspopup="dialog"]'));
      }
      const targets = [...candidates].map(point).filter(Boolean);
      return targets.length === 1 ? targets[0] : null;
    }]);
  }
  if (id === "jimeng") {
    choices.unshift(["dismiss", () => {
      const overlay = [...document.querySelectorAll(".lv-modal")].filter(visible).find((node) =>
        /活动|新品|全新|福利|限时|体验|模型/.test(valueOf(node)) &&
        !/验证码|扫码登录|请先登录|密码登录|安全验证|协议|授权|同意/.test(valueOf(node)));
      const close = overlay?.querySelector('.lv-modal-close-icon,.lv-modal-close-btn,[aria-label="关闭"],[title="关闭"]');
      return point(close?.closest('button,[role="button"],.lv-modal-close-btn,.lv-modal-close') || close);
    }], ["credit-detail", () => {
      const button = control.find((node) => /积分余额/.test(valueOf(node)) && node.matches('button[class*="balance-row-"]'));
      return point(button);
    }]);
  }
  choices.push(["menu", () => [...(selectors[id] ? document.querySelectorAll(selectors[id]) : []), ...control]
    .map(point).find(Boolean)]);
  let action;
  for (const [key, targetOf] of choices) {
    if (used.includes(key)) continue;
    const target = targetOf();
    if (target) { action = { key, ...target }; break; }
  }
  return { amount, source, expires: [...dates.values()].slice(0, 12), action, official: true,
    conflictingAmounts: selected.size > 1 || (selected.size === 0 && controlAmounts.size > 1) };
}

async function processBalancePage(page, platform, navigate) {
  const config = { id: platform.id, day: input.day, hosts: platform.hosts };
  const balanceUrl = platform.balanceUrl || platform.url;
  let amount = null;
  let source;
  let official;
  let conflictingAmounts = false;
  let attemptedEntry = false;
  const dates = new Map();
  const used = [];
  try {
    if (navigate || platform.balanceUrl) await page.goto(balanceUrl, { waitUntil: "domcontentloaded", timeout: 14000 });
    let idle = 0;
    let restarted = false;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const view = await page.evaluate(scanBalance, { ...config, used });
      official = view.official;
      conflictingAmounts ||= view.conflictingAmounts === true;
      if (view.amount != null && (source !== "official" || view.source === "official")) {
        amount = view.amount;
        source = view.source;
      }
      for (const item of view.expires || []) dates.set(item.scope + item.day + item.time + (item.amount ?? ""), item);
      if (view.action) {
        const { key, x, y } = view.action;
        used.push(key);
        attemptedEntry ||= !["close", "dismiss"].includes(key);
        idle = 0;
        await page.mouse.click(x, y, { label: "打开官方积分余额或有效期明细" });
      } else if (++idle >= 4) {
        if (!navigate && !platform.balanceUrl && !restarted && amount === null && dates.size === 0) {
          restarted = true;
          used.length = 0;
          idle = 0;
          await page.goto(balanceUrl, { waitUntil: "domcontentloaded", timeout: 14000 });
        } else break;
      }
      await page.waitForTimeout(500);
    }
    if (amount === null && !dates.size) {
      const status = await page.evaluate(scan, config);
      if (status.status === "login" && status.authEvidence === "official_login") return { id: platform.id, status: "login" };
      if (status.status === "verify") return { id: platform.id, status: "verify" };
    }
  } catch {
    if (amount === null && !dates.size) return { id: platform.id, status: "unavailable" };
  }
  const reason = official === false ? "outside_official_page" : conflictingAmounts ? "conflicting_totals" :
    attemptedEntry ? "amount_not_found" : "entry_not_found";
  return { id: platform.id, status: amount === null && !dates.size ? "unknown" : "balance", amount, source,
    expires: [...dates.values()], reason: amount === null ? reason : undefined };
}

async function processPage(page, platform, navigate) {
  let didClaim = false;
  try {
    if (navigate) {
      try { await page.goto(platform.url, { waitUntil: "domcontentloaded", timeout: 12000 }); }
      catch (error) {
        if (!/timeout|net::ERR_(?:CONNECTION|TIMED_OUT|NETWORK_CHANGED)/i.test(error?.message || "")) throw error;
        await page.goto(platform.url, { waitUntil: "domcontentloaded", timeout: 16000 });
      }
    }
    // 小浣熊更新公告会盖住“领取积分”按钮，使可见性与命中检测失败。公告出现时机不定，
    // 先等页面关键文案渲染，再多轮关闭，避免关早了弹窗才弹出、重新遮挡按钮。
    if (platform.id === "raccoon") {
      try {
        await page.waitForFunction(
          () => /今日积分|领取积分|我知道了/.test(document.body.innerText),
          undefined, { timeout: 8000 });
        for (let attempt = 0; attempt < 3; attempt += 1) {
          await page.evaluate(() => {
            const clean = (value) => (value || "").trim().replace(/\s+/g, " ");
            const closers = [...document.querySelectorAll("button,[role=button],a")].filter((node) => {
              const text = clean(node.innerText);
              const box = node.getBoundingClientRect();
              return /^(?:我知道了|知道了|关闭|跳过|下次再说)$/.test(text) && box.width > 0 && box.height > 0;
            });
            closers.forEach((node) => node.click());
          });
          await page.waitForTimeout(400);
        }
      } catch { /* 没有公告弹窗时保持原状。 */ }
    }
    // 扣子（现 TRAE轻量版）把每日登录积分放在「获取明细」页签里，先按官方入口打开，再让扫描只读回执。
    if (platform.id === "coze") {
      const lite = /lite\.trae\.cn/.test(platform.url || "");
      try {
        // 新站 lite.trae.cn 的默认页签是「消耗明细」，直接用 record_tab=acquisition 打开「获取明细」。
        await page.goto(lite
          ? "https://lite.trae.cn/subscription/usage?from_entrance=space_sider_bar&record_tab=acquisition&tab=999&preset=last_3_days"
          : "https://www.coze.cn/subscription/usage?from_entrance=space_sider_bar&tab=999&preset=last_3_days",
        { waitUntil: "domcontentloaded", timeout: 20000 });
        await page.waitForTimeout(2000);
        try {
          await page.click("text=获取明细", { timeout: 8000, label: "切换到获取明细" });
        } catch { /* 已经在「获取明细」页签时点不到也继续。 */ }
        // 明细表格展开后再等当天的每日登录发放行渲染，避免固定等待过短落到 reading。
        await page.waitForFunction(
          () => /\b每日登录\b/.test(document.body.innerText) && /\b20\d{2}-\d{2}-\d{2}\b/.test(document.body.innerText),
          undefined, { timeout: 12000 });
      } catch { /* 读取失败时交回下面的通用扫描。 */ }
    }
    if (platform.id === "jimeng") {
      try {
        await page.waitForFunction(
          () => Boolean(document.querySelector('[class*="credit-amount-container-"], [class*="compact-credit-display-anchor-"]')),
          undefined, { timeout: 10000 });
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const anchor = await page.evaluate(() => {
            const el = document.querySelector('[class*="credit-amount-container-"], [class*="compact-credit-display-anchor-"]');
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
          });
          if (!anchor) break;
          await page.mouse.click(anchor.x, anchor.y, { label: "打开积分面板" });
          try {
            await page.waitForFunction(
              () => [...document.querySelectorAll("button")].some((button) =>
                /^(?:积分余额[：:]\s*\d+|积分\s*\d+)$/.test((button.innerText || "").trim().replace(/\s+/g, " "))),
              undefined, { timeout: 5000 });
          } catch { continue; }
          const opened = await page.evaluate(() => {
            const button = [...document.querySelectorAll("button")].find((item) =>
              /^(?:积分余额[：:]\s*\d+|积分\s*\d+)$/.test((item.innerText || "").trim().replace(/\s+/g, " ")) &&
              item.getBoundingClientRect().width > 0);
            if (!button) return false;
            button.click();
            return true;
          });
          if (!opened) continue;
          try {
            await page.waitForFunction(() => /每日免费积分/.test(document.body.innerText), undefined, { timeout: 5000 });
          } catch { /* 明细未渲染时交回通用扫描。 */ }
          break;
        }
      } catch { /* 读取失败时交回下面的通用扫描。 */ }
    }
    // 小云雀的积分记录藏在积分徽章弹出的面板里。先展开徽章并等记录行渲染，
    // 避免面板尚未打开时落到 balance/reading，或展开瞬间记录未渲染而落到通用 unknown。
    if (platform.id === "xiaoyunque") {
      try {
        await page.waitForFunction(
          () => [...document.querySelectorAll('button[class*="pointsBadgeButton-"]')]
            .some((node) => node.getBoundingClientRect().width > 0),
          undefined, { timeout: 10000 });
        const expanded = await page.evaluate(() => {
          const badge = [...document.querySelectorAll('button[class*="pointsBadgeButton-"]')]
            .find((node) => node.getBoundingClientRect().width > 0);
          if (!badge) return false;
          if (badge.getAttribute("aria-expanded") !== "true") badge.click();
          return true;
        });
        if (expanded) {
          await page.waitForFunction(
            () => [...document.querySelectorAll('[class*="pointsRecordItem"]')]
              .some((node) => node.getBoundingClientRect().width > 0),
            undefined, { timeout: 8000 });
        }
      } catch { /* 面板未展开时交回下面的通用扫描。 */ }
    }
    // 椒图的「每日登录奖励」进页面即自动发放，但只有在头像菜单 → 使用记录里才看得到到账行。
    // 先主动把这个面板打开并等表格渲染，避免读不到记录而落到 unknown。
    if (platform.id === "jiaotu") {
      try {
        const menuOpen = await page.evaluate(() => /使用记录|退出登录/.test(document.body.innerText));
        if (!menuOpen) {
          const avatar = await page.evaluate(() => {
            const el = document.querySelector(".i-avatar");
            if (!el) return null;
            const box = el.getBoundingClientRect();
            return box.width > 0 ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
          });
          if (avatar) {
            await page.mouse.click(avatar.x, avatar.y, { label: "打开账户菜单" });
            await page.waitForTimeout(1500);
          }
        }
        const hasTable = await page.evaluate(() => /任务类型|签到赠送/.test(document.body.innerText));
        if (!hasTable) {
          try { await page.click('text="使用记录"', { label: "打开使用记录" }); } catch { /* 菜单未开时交回扫描 */ }
          await page.waitForTimeout(1200);
          await page.waitForFunction(() => /签到赠送/.test(document.body.innerText), undefined, { timeout: 8000 });
        }
      } catch { /* 面板未展开时交回下面的通用扫描。 */ }
    }
    const config = { id: platform.id, hosts: platform.hosts, day: input.day };
    const read = () => page.evaluate(scan, config);
    let state;
    let observedSession;
    const attempts = new Map();
    let idle = 0;
    let actions = 0;
    // Navigation may be retried. A reward may only be submitted once.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      state = await read();
      const { status, target, phase } = state;
      observedSession = state.sessionEvidence || observedSession;
      if (["confirmed", "already", "automatic", "verify"].includes(status)) break;
      if (target) {
        const mayClaim = phase === "claim" || phase === "entry";
        if (mayClaim && input.mode !== "claim") {
          state.status = "ready";
          break;
        }
        const used = attempts.get(phase) || 0;
        // 领取类动作整轮只点一次（didClaim 兜底）；打开/关闭类动作允许重试一次，
        // 用于对付吞掉首次点击的页面浮层。
        if (didClaim && mayClaim) {
          if (++idle >= 8) break;
          await page.waitForTimeout(600);
          continue;
        }
        if (used < (mayClaim ? 1 : 2) && actions < 8) {
          attempts.set(phase, used + 1);
          actions += 1;
          idle = 0;
          if (mayClaim) didClaim = true;
          const label = mayClaim ? "领取今日免费额度" : "打开今日额度明细";
          await page.mouse.click(target.x, target.y, { label });
        }
      } else if (++idle >= 8) {
        break;
      }
      await page.waitForTimeout(target ? 800 : 600);
    }
    let { status, detail, amount, clip, authEvidence } = state || { status: "unknown", detail: "页面未返回状态。" };
    if (didClaim && (status === "already" || status === "confirmed")) status = "claimed";
    else if (status === "confirmed") status = "already";
    if (didClaim && !["claimed", "automatic", "verify"].includes(status)) {
      status = "unconfirmed";
      detail = "已尝试领取，页面未给出可核对的到账确认。请先检查官方明细。";
    }
    if (status === "ready") detail = "已登录。官方签到入口可以领取。";
    if (status === "reading") {
      status = "unknown";
      detail = "打开了积分入口，当前页面没有足够的到账信息。";
    }
    let evidence;
    if (input.screenshots && clip && ["claimed", "already", "automatic"].includes(status)) {
      try {
        const path = input.screenshots[platform.id];
        await page.screenshot({ path, clip });
        evidence = true;
      } catch {
        // The verified text is still available if a clip cannot be captured.
      }
    }
    return { id: platform.id, status, detail, amount: amount ?? null, evidence: evidence === true,
      authEvidence: status === "login" ? authEvidence : undefined,
      sessionEvidence: status === "login" ? undefined : observedSession };
  } catch {
    return { id: platform.id, status: didClaim ? "unconfirmed" : "unknown",
      detail: didClaim ? "领取操作已发送，核对回执时页面中断。请先检查官方明细。" :
        "Ego 页面暂时无法完成操作，请打开官网复核。", amount: null };
  }
}

function officialHost(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" ? hostname : null;
  } catch { return null; }
}

async function retainedPages(task, platforms) {
  const webPlatforms = input.webPlatforms || platforms;
  const allHosts = ({ hosts, loginHosts = [] }) => [...hosts, ...loginHosts];
  const knownHosts = new Set(webPlatforms.flatMap(allHosts));
  const selectedHosts = new Set(platforms.flatMap(allHosts));
  const retained = [];
  const blank = [];
  for (const tab of await task.tabs()) {
    const host = officialHost(tab.url);
    if (knownHosts.has(host)) {
      retained.push({ host, tab });
    } else if (tab.label && tab.url === "about:blank") {
      blank.push(tab.page);
    }
  }
  async function adopt(entry) {
    if (!entry.page) entry.page = entry.tab.label ? entry.tab.page : await task.adopt(entry.tab.page);
    return entry.page;
  }
  return async ({ hosts, loginHosts = [] }) => {
    const index = retained.findIndex(({ host }) => hosts.includes(host) || loginHosts.includes(host));
    if (index >= 0) return { page: await adopt(retained.splice(index, 1)[0]), reused: true };
    if (blank.length) return { page: blank.shift(), reused: false };
    try {
      return { page: await task.newPage(), reused: false };
    } catch (error) {
      if (input.mode === "connect" ||
          (error.name !== "PageBudgetError" && !/Page budget reached/i.test(error.message))) throw error;
      for (const entry of retained) {
        if (entry.tab.active || selectedHosts.has(entry.host)) continue;
        const site = webPlatforms.find(({ hosts }) => hosts.includes(entry.host));
        if (site) return { page: await adopt(entry), restoreUrl: site.url, reused: false };
      }
      throw error;
    }
  };
}

try {
  const spaces = await listTaskSpaces();
  const existing = spaces.find((space) => space.name === spaceName);
  if (existing?.ownership === "agentDelegatedToUser" && !input.resume) {
    announce({ awaitingLogin: true });
  } else {
    if (!existing) task = await taskSpace(spaceName);
    else if (existing.ownership === "agentDelegatedToUser") task = await takeOverTaskSpace(existing.id);
    else if (existing.ownership === "user") task = await claimTaskSpace(existing.id);
    else task = await taskSpace(existing.id);

    const pageFor = await retainedPages(task, input.platforms);
    if (input.mode === "connect") {
      for (const platform of input.platforms) {
        const { page, reused } = await pageFor(platform);
        if (reused) continue;
        try {
          await page.goto(platform.url, { waitUntil: "domcontentloaded", timeout: 10000 });
        } catch {
          // The official target can still be reopened in the user-controlled window.
        }
      }
      await task.handOff();
      announce({ awaitingLogin: true, connected: input.platforms.length });
    } else {
      const results = [];
      for (const platform of input.platforms) {
        const tab = await pageFor(platform).catch(() => null);
        const result = tab ? input.mode === "balance" ? await processBalancePage(tab.page, platform, !tab.reused) :
          await processPage(tab.page, platform, !input.resume || !tab.reused) :
          { id: platform.id, status: input.mode === "balance" ? "unavailable" : "unknown",
            amount: null, detail: "Ego 无法打开新的平台官网标签页。" };
        if (tab?.restoreUrl) {
          try { await tab.page.goto(tab.restoreUrl, { waitUntil: "domcontentloaded", timeout: 12000 }); }
          catch { result.detail += " 原平台官网未能重新载入。"; }
        }
        results.push(result);
      }
      await task.finish({ keep: "all" });
      announce({ results });
    }
  }
} catch {
  if (task) {
    try { await task.finish({ keep: "all" }); } catch { /* Existing tabs stay open if the user has control. */ }
  }
  announce({ error: "Ego 暂时无法完成操作。请确认 Ego 已安装并可打开，然后重试。" });
}
