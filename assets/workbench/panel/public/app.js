const $ = (id) => document.getElementById(id);
const ownTab = new Set();
const labels = {
  claimed: "本次已领取", already: "今日已领", automatic: "自动到账",
  ready: "可领取", login: "需登录", verify: "需验证",
  permission: "需辅助功能授权", unavailable: "客户端未就绪", ineligible: "当前无领取资格",
  paused: "官方服务暂停",
  unknown: "已检查 · 未确认", unconfirmed: "已尝试领取 · 未确认到账",
};
const confirmed = new Set(["claimed", "already", "automatic"]);
const describeReceipt = (row) => [row?.detail, row?.review?.detail && "最近复核：" + row.review.detail].filter(Boolean).join(" ");
const dailyIssues = {
  unknown: "未确认", unconfirmed: "待核对", "runner-error": "执行异常", busy: "工作台忙", ready: "可领取",
  login: "需登录", verify: "需验证", permission: "需系统授权", handoff: "等待网页登录完成",
  unavailable: "客户端未就绪", "client-unavailable": "未在标准位置找到客户端",
  paused: "官方服务暂停",
};
const paused = (platform) => Boolean(state?.day && platform.pausedSince && state.day >= platform.pausedSince);
const selectable = (platform) => platform.supported !== false && !paused(platform) && (!platform.desktop || platform.native);
const names = new Map();
const number = new Intl.NumberFormat("zh-CN");
const clientScope = (platform) => "本次仅查看 " + platform.name + " 官方客户端的登录提示和免费权益页" +
  (platform.verifyOnly ? "并核对今日发放。" : "，可领时点击一次并核对回执。") +
  "结果保存在本机工作台，不截图。";
const time = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "numeric", day: "numeric",
  hour: "2-digit", minute: "2-digit", hour12: false,
});
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", dateStyle: "short" });
let state;
let initialized = false;
let inFlight = false;
let dialogAction;
let lastResults = new Map();
const clientFeedback = new Map();
let refreshQueue = Promise.resolve();

function message(text, error = false) {
  $("notice").textContent = text;
  $("notice").hidden = !text;
  $("notice").classList.toggle("error", error);
}

async function readState() {
  const response = await fetch("/api/state");
  if (!response.ok) throw new Error("无法读取面板状态。请重新打开本机面板。");
  state = await response.json();
  for (const platform of state.platforms) {
    names.set(platform.id, platform);
    if (!initialized && selectable(platform)) ownTab.add(platform.id);
    if (paused(platform)) ownTab.delete(platform.id);
  }
  initialized = true;
}

let scheduleRevision;
let savingSchedule = false;
const scopeInputs = () => [...$("scope-list").querySelectorAll("input:checked")];

function updateScheduleForm() {
  const unlimited = $("no-expiry").checked;
  $("end-label").hidden = unlimited;
  $("schedule-through").disabled = unlimited;
  $("schedule-through").min = [$("schedule-from").value, state.day].sort().at(-1);
  $("no-expiry-note").hidden = !unlimited;
  $("scope-count").textContent = "已选 " + scopeInputs().length + " 家";
  $("schedule-save").textContent = unlimited ? "确认长期授权" : "确认授权";
  $("schedule-error").hidden = true;
}

async function openSchedule() {
  if (!state || $("schedule").open) return;
  $("edit-schedule").disabled = true;
  try {
    const response = await fetch("/api/daily", { cache: "no-store" });
    if (!response.ok) throw new Error("暂时无法读取定时授权，请检查本机数据目录。");
    const { trial, revision } = await response.json();
    if (!revision) throw new Error("请先重启新版工作台。");
    scheduleRevision = revision;
    const today = state.day;
    const expired = trial && !trial.unlimited && trial.through < today;
    const start = trial && !expired ? trial.from : today;
    const end = new Date([today, start].sort().at(-1) + "T00:00:00Z");
    end.setUTCDate(end.getUTCDate() + 6);
    $("schedule-from").value = start;
    $("schedule-through").value = trial?.through && !expired ? trial.through : end.toISOString().slice(0, 10);
    $("schedule-form").elements.period.value = trial?.unlimited ? "unlimited" : "fixed";
    $("disable-schedule").hidden = !trial;
    $("scope-list").replaceChildren();
    for (const item of state.platforms.filter(selectable)) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = item.id;
      input.checked = trial?.ids.includes(item.id) ?? false;
      label.append(input, item.name);
      $("scope-list").append(label);
    }
    updateScheduleForm();
    $("schedule").showModal();
    $("schedule").scrollTop = 0;
  } catch (error) { message(error.message, true); }
  finally { $("edit-schedule").disabled = false; }
}

async function saveSchedule(off) {
  if (savingSchedule) return;
  const ids = scopeInputs().map((input) => input.value);
  const unlimited = $("no-expiry").checked;
  const data = off ? { duration: "off" } : {
    duration: unlimited ? "unlimited" : "fixed", ids,
    from: $("schedule-from").value, through: unlimited ? null : $("schedule-through").value,
  };
  if (off && !window.confirm("关闭自动领取授权？下次定时任务将跳过领取。已有记录会保留，正在执行的任务不受影响。")) return;
  try {
    if (!off && !ids.length) throw new Error("请至少选择一个授权平台。");
    savingSchedule = true;
    for (const button of $("schedule-form").querySelectorAll("button")) button.disabled = true;
    const response = await fetch("/api/daily/approval", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Panel-Key": state.key },
      body: JSON.stringify({ ...data, approved: true, revision: scheduleRevision }),
    });
    const result = await response.json();
    if (!response.ok || !result.saved) throw new Error(result.error || "设置未能保存。");
    $("schedule").close();
    message(off ? "已关闭自动领取授权。历史记录已保留。" : "已保存授权。下次定时任务将按新设置执行。");
    await readDaily();
  } catch (error) {
    $("schedule-error").textContent = error.message;
    $("schedule-error").hidden = false;
  } finally {
    savingSchedule = false;
    for (const button of $("schedule-form").querySelectorAll("button")) button.disabled = false;
  }
}

$("edit-schedule").addEventListener("click", openSchedule);
$("schedule-cancel").addEventListener("click", () => $("schedule").close());
$("schedule").addEventListener("cancel", (event) => { if (savingSchedule) event.preventDefault(); });
$("schedule-form").addEventListener("input", updateScheduleForm);
$("schedule-form").addEventListener("submit", (event) => { event.preventDefault(); saveSchedule(false); });
$("disable-schedule").addEventListener("click", () => saveSchedule(true));


async function readDaily() {
  try {
    const response = await fetch("/api/daily");
    if (!response.ok) return;
    const { trial, today } = await response.json();
    const status = !trial ? "未授权" : trial.active ? "授权中" : trial.from > state.day ? "尚未生效" : "已到期";
    $("daily-status").textContent = trial ?
      status + " · " + trial.count + " 个平台 · " + trial.from +
      (trial.unlimited ? " 起长期有效，直到手动关闭" : " 至 " + trial.through + "（含当天）") :
      "未授权 · 可选择平台和期限，运行时间由系统计划任务或助手设置。";
    if (today?.results) {
      const received = today.results.filter(({ status }) => confirmed.has(status)).length;
      const issues = today.results.filter(({ status }) => dailyIssues[status]).map(({ id, status }) =>
        (names.get(id)?.name || id) + " " + dailyIssues[status]);
      $("daily-results").textContent = "今日确认到账 " + received + " 项" + (issues.length ? "。" + issues.join("、") : "。");
    } else $("daily-results").textContent = "";
  } catch { /* Keep account and claim controls available if the summary cannot be loaded. */ }
}

function refreshDashboard(external = false) {
  const refresh = refreshQueue.then(async () => {
    if (external && inFlight) return;
    await readState();
    if (external && inFlight) return;
    if (external) {
      lastResults.clear();
      clientFeedback.clear();
    }
    render();
    await readDaily();
  });
  refreshQueue = refresh.catch(() => {});
  return refresh;
}

function card(platform, today, blocked) {
  const fragment = $("card-template").content.cloneNode(true);
  const set = (selector, value) => { fragment.querySelector(selector).textContent = value; };
  set(".platform-icon", platform.short);
  fragment.querySelector(".platform-icon").classList.add(platform.color);
  set("h3", platform.name);
  set(".kind", platform.kind);
  set(".description", platform.description);
  const binding = state.accounts[platform.id];
  const account = binding?.status;
  const connection = platform.supported === false ? ["", "本系统暂无客户端适配"] :
    platform.native ? ["", "沿用客户端登录"] : platform.desktop ? ["", "在客户端连接"] : (
    account === "connected" ? ["connected", binding.source === "user" ? "已登录 · 本人确认" : "已登录"] :
    (account === "verify" ? ["verify", "需验证"] : (account === "login" ? ["login", "官网要求登录"] :
      ["", "会话待确认"]))
  );
  const chip = fragment.querySelector(".chip");
  chip.textContent = connection[1];
  if (connection[0]) chip.classList.add(connection[0]);
  if (binding?.at) chip.title = "会话状态更新于 " + time.format(new Date(binding.at));
  if (paused(platform)) {
    set(".today", labels.paused);
  } else if (today) {
    const label = labels[today.status] || "未确认";
    set(".today", today.amount == null ? label : label + " · " + number.format(today.amount) + " " + platform.unit);
    fragment.querySelector(".today").title = today.detail;
  } else {
    set(".today", "今日尚无核对记录");
  }

  const label = fragment.querySelector(".card-select");
  const box = label.querySelector("input");
  label.hidden = !selectable(platform);
  label.querySelector("span").textContent = "选择 " + platform.name;
  box.checked = ownTab.has(platform.id);
  box.disabled = blocked;
  box.addEventListener("input", () => {
    if (box.checked) ownTab.add(platform.id);
    else ownTab.delete(platform.id);
    updateToolbar();
  });

  const action = fragment.querySelector(".action");
  action.hidden = paused(platform) || platform.supported === false;
  const serviceNotice = fragment.querySelector(".service-notice");
  if (paused(platform) && platform.noticeUrl) {
    serviceNotice.href = platform.noticeUrl;
    serviceNotice.hidden = false;
  }
  const check = fragment.querySelector(".card-check");
  check.hidden = !selectable(platform) || platform.verifyOnly === true;
  check.disabled = platform.native ? inFlight || state.busy : blocked;
  check.addEventListener("click", () => authorize("check", [platform.id]));
  if (paused(platform)) set(".client-feedback", platform.pauseReason);
  else if (today) set(".client-feedback", describeReceipt(today));
  action.textContent = platform.verifyOnly ? "核对试用权益" : platform.native ? "领取今日礼包" : platform.desktop ? "复制客户端领取指令" :
    (account === "login" ? "去官网登录" : (account === "verify" ? "去官网验证" :
      (account ? "打开官网" : "连接账户")));
  action.disabled = platform.native ? inFlight || state.busy : blocked;
  if (platform.native) {
    const confirmation = fragment.querySelector(".client-confirm");
    confirmation.id = platform.id + "-approval";
    const approve = confirmation.querySelector(".client-approve");
    const cancel = confirmation.querySelector(".client-cancel");
    confirmation.querySelector("p").textContent = clientScope(platform);
    if (platform.verifyOnly) approve.textContent = "同意并核对";
    action.setAttribute("aria-controls", confirmation.id);
    action.setAttribute("aria-expanded", "false");
    const showConfirmation = (show) => {
      confirmation.hidden = !show;
      action.setAttribute("aria-expanded", String(show));
      if (show) approve.focus();
      else action.focus();
    };
    action.addEventListener("click", () => showConfirmation(confirmation.hidden));
    cancel.addEventListener("click", () => showConfirmation(false));
    approve.addEventListener("click", () => act({ mode: platform.verifyOnly ? "check" : "claim",
      ids: [platform.id], screenshots: false }));
    const download = fragment.querySelector(".client-download");
    if (platform.download && today?.status === "unavailable") {
      download.href = platform.download;
      download.hidden = false;
    }
    const feedback = clientFeedback.get(platform.id) || describeReceipt(today) ||
      (state.busy && !inFlight ? "工作台正在处理另一项操作，完成后会自动更新。" : "");
    set(".client-feedback", feedback);
  } else if (platform.desktop) action.addEventListener("click", () => copyDesktop(platform));
  else action.addEventListener("click", () => authorize("connect", [platform.id]));
  const selfConfirm = fragment.querySelector(".self-confirm");
  selfConfirm.hidden = paused(platform) || platform.desktop === true || account === "connected";
  selfConfirm.disabled = blocked;
  selfConfirm.addEventListener("click", () => authorize("confirm-session", [platform.id]));
  const disconnect = fragment.querySelector(".disconnect");
  disconnect.hidden = !account || platform.desktop === true;
  disconnect.disabled = blocked;
  disconnect.addEventListener("click", () => authorize("disconnect", [platform.id]));
  return fragment;
}

function updateToolbar() {
  const blocked = !state || inFlight || state.busy || state.pending.length > 0;
  $("check").disabled = blocked || ownTab.size === 0;
  $("claim").disabled = blocked || ownTab.size === 0;
  $("balance").disabled = blocked || ownTab.size === 0;
  $("select-all").disabled = blocked;
  $("resume").disabled = inFlight || state?.busy;
  $("resume-confirm").disabled = inFlight || state?.busy;
  const needsLogin = loginCandidates().length > 0;
  $("daily-login").hidden = !needsLogin;
  $("daily-login").disabled = blocked;
  const selectableCount = state?.platforms.filter(selectable).length || 0;
  $("select-all").checked = selectableCount > 0 && ownTab.size === selectableCount;
  $("select-all").indeterminate = ownTab.size > 0 && ownTab.size < selectableCount;
}

function loginCandidates() {
  return state?.platforms.filter((platform) => !platform.desktop && !paused(platform) &&
    ["login", "verify"].includes(state.accounts[platform.id]?.status)).map(({ id }) => id).slice(0, 8) || [];
}

function renderBalances() {
  const rows = state.balances || {};
  const now = new Date();
  const credited = new Set(state.records.filter((row) => row.day === state.day &&
    row.binding === state.accounts[row.id]?.binding && confirmed.has(row.status)).map((row) => row.id));
  const verifiedToday = Object.values(rows).filter((row) =>
    row.amount != null && dayFormat.format(new Date(row.at)) === state.day).length;
  $("balance-summary").textContent = "今日到账 " + credited.size + " / " + state.platforms.length +
    " 家 · 已核对账户余额 " + verifiedToday + " / " + state.platforms.length + " 家";
  $("balance-rows").replaceChildren(...state.platforms.map((platform) => {
    const current = rows[platform.id];
    const active = current?.expires.filter((item) => item.day >= state.day &&
      (!item.time || new Date(item.day + "T" + item.time + ":00+08:00") > now)) || [];
    const minimum = Math.max(0, ...active.filter((item) => item.scope === "upcoming").map((item) => item.amount || 0));
    const tr = document.createElement("tr");
    tr.insertCell().textContent = platform.name;
    const balance = tr.insertCell();
    if (current?.amount != null) {
      balance.textContent = number.format(current.amount) + " " + platform.unit;
      balance.className = "balance-value";
      if (["breakdown", "ledger"].includes(current.source)) {
        const detail = document.createElement("p");
        detail.className = "balance-detail";
        detail.textContent = current.source === "breakdown" ? "按官方剩余分项加总" : "按核对日最新一笔官方流水";
        balance.append(detail);
      }
    } else {
      balance.textContent = minimum > 0 ? "至少 " + number.format(minimum) + " " + platform.unit : current ?
        (["unknown", "balance"].includes(current.status) ? "未读到余额" : labels[current.status] || "未读到余额") :
        platform.supported === false ? "请在客户端查看" : "尚未核对";
      if (current) {
        const detail = document.createElement("p");
        detail.className = "balance-detail";
        detail.textContent = minimum > 0 ? "已核实的到期批次，账户总额待核对。" :
          current.status === "balance" ? "已读到到期批次，账户总余额仍待核对。" :
          current.detail || "本轮未识别到账户总额。";
        balance.append(detail);
      }
    }
    const upcoming = tr.insertCell();
    for (const [scope, title] of [["upcoming", "待到期"], ["dailyGrant", "发放记录标注"]]) {
      const entries = active.filter((item) => item.scope === scope);
      if (!entries.length) continue;
      const paragraph = document.createElement("p");
      paragraph.textContent = title + " · " + entries.map((item) =>
        item.day + (item.time ? " " + item.time : "") +
        (item.amount == null ? "" : "（" + number.format(item.amount) + " " + platform.unit + "）")).join("、");
      upcoming.append(paragraph);
    }
    if (!upcoming.childElementCount) upcoming.textContent =
      current?.expires.length ? "先前记录的日期已过" : current ? "未读到具体日期" : "—";
    const policy = tr.insertCell();
    if (platform.expiryRule) {
      const link = document.createElement("a");
      link.href = platform.expiryRule.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "官方规则";
      policy.append(platform.expiryRule.text + " ", link);
      if (credited.has(platform.id) && Number.isInteger(platform.expiryRule.daysUntilEnd)) {
        const date = new Date(state.day + "T00:00:00Z");
        date.setUTCDate(date.getUTCDate() + platform.expiryRule.daysUntilEnd);
        const estimate = document.createElement("p");
        estimate.className = "when";
        estimate.textContent = "今日赠分按规则截至 " + date.toISOString().slice(0, 10) + " 24:00";
        policy.append(estimate);
      }
    } else {
      policy.textContent = "暂无已核实规则";
    }
    const checked = tr.insertCell();
    checked.className = "when";
    checked.textContent = current ? time.format(new Date(current.at)) : "—";
    if (current && dayFormat.format(new Date(current.at)) !== state.day) checked.append("（历史）");
    return tr;
  }));
}

function render() {
  if (!state) return;
  document.querySelector(".intro-actions").setAttribute("aria-busy", String(inFlight));
  const todays = state.records.filter((item) => item.day === state.day &&
    item.binding === state.accounts[item.id]?.binding);
  const blocked = inFlight || state.busy || state.pending.length > 0;
  $("day").textContent = state.day.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$1 年 $2 月 $3 日 · 北京时间") + (state.release ? " · v" + state.release : "");
  $("web-count").textContent = String(state.platforms.filter((p) => !p.desktop).length);
  $("connected-count").textContent = String(Object.values(state.accounts).filter((account) => account.status === "connected").length);
  $("received-count").textContent = String(todays.filter((item) => confirmed.has(item.status)).length);
  $("pending").hidden = state.pending.length === 0;
  $("pending-label").textContent = state.pending.map((id) => names.get(id)?.name || id).join("、");
  $("cards").setAttribute("aria-busy", String(inFlight));
  $("cards").replaceChildren(...state.platforms.map((platform) =>
    card(platform, lastResults.get(platform.id) || todays.find((item) => item.id === platform.id), blocked)));

  const shown = [...lastResults.values(), ...state.records.filter((item) =>
    lastResults.get(item.id)?.day !== item.day)].slice(0, 60);
  const rows = shown.map((item) => {
    const tr = document.createElement("tr");
    tr.insertCell().textContent = names.get(item.id)?.name || item.id;
    const result = tr.insertCell();
    const pill = document.createElement("span");
    pill.className = "table-status " + item.status;
    pill.textContent = labels[item.status] || "待核对";
    result.appendChild(pill);
    result.title = describeReceipt(item);
    tr.insertCell().textContent = item.amount == null ? "—" : number.format(item.amount) + " " + names.get(item.id).unit;
    const date = tr.insertCell();
    date.className = "when";
    const checkedAt = item.review?.at || item.at;
    date.textContent = checkedAt ? time.format(new Date(checkedAt)) : "—";
    const proof = tr.insertCell();
    if (item.proof) {
      const link = document.createElement("a");
      link.href = "/proof/" + encodeURIComponent(item.proof);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "查看截图";
      proof.appendChild(link);
      if (item.review?.detail) proof.append(" · 最近复核：" + item.review.detail);
    } else {
      proof.textContent = describeReceipt(item) || "—";
    }
    return tr;
  });
  if (rows.length === 0) {
    const tr = document.createElement("tr");
    const td = tr.insertCell();
    td.className = "empty";
    td.colSpan = 5;
    td.textContent = "核对或领取后，这里会显示逐站结果。";
    rows.push(tr);
  }
  $("records").replaceChildren(...rows);
  renderBalances();
  updateToolbar();
}

const descriptions = {
  connect: ["打开平台官网", "在 Ego 打开所选官网。现有会话仍有效时可以直接返回面板，遇到官网登录提示时由你处理。", "打开 Ego"],
  check: ["核对今日额度", "允许本轮读取所选官方页面的登录提示、免费入口和到账记录，并把核对结果保存在本机。", "同意并核对"],
  resume: ["返回核对", "确认你已交还 Ego 控制权。允许本轮读取这些官网的登录状态、免费入口和到账记录。", "同意并核对"],
  "resume-confirm": ["确认已在官网登录", "记录你在官网确认的会话状态，返回工作台重新核对所选平台的入口与到账。", "确认并核对"],
  "confirm-session": ["确认已登录", "只记录你在 Ego 里看到的该站官网登录状态。领取和到账仍按官方页面核对。", "记为已登录"],
  claim: ["领取今日免费额度", "允许本轮读取所选官网的登录状态、免费资格、领取入口及到账记录，点击可用的免费领取按钮，并把结果保存在本机。本轮页面响应会在点击后短时复查。", "同意并领取"],
  balance: ["核对余额和有效期", "本轮查看所选平台官网或官方客户端的可用余额、积分到期日期及相关登录或验证提示。最近一次结果保存在本机工作台。此操作不截图、不领取。", "同意并核对"],
  disconnect: ["断开面板绑定", "移除该平台在面板中的连接状态。仍可在原平台账号设置里管理登录会话。", "断开"],
};

function authorize(mode, ids) {
  if (!ids.length || inFlight) return;
  dialogAction = { mode, ids };
  const [title, detail, actionLabel] = descriptions[mode];
  const webSelected = ids.some((id) => !names.get(id)?.desktop);
  const nativeSelected = ids.map((id) => names.get(id)).filter((platform) => platform?.native);
  $("confirm-title").textContent = title;
  $("confirm-platforms").textContent = ids.map((id) => names.get(id)?.name || id).join("、");
  const clientDetail = "本轮允许在 " + nativeSelected.map(({ name }) => name).join("、") + " 官方客户端查看登录提示和免费领取状态" +
    (mode === "claim" ? "，点击今日免费礼包并短时核对回执" : "") +
    "。结果保存在本工作台的 local-data/records.json。";
  $("confirm-detail").textContent = nativeSelected.length && mode !== "balance" ? (webSelected ? detail + " " : "") + clientDetail : detail;
  $("approve").textContent = actionLabel;
  $("screenshot").checked = false;
  $("screenshot-row").hidden = !webSelected || !["claim", "check", "resume", "resume-confirm"].includes(mode);
  $("confirm").returnValue = "";
  $("confirm").showModal();
}

async function act({ mode, ids, screenshots }) {
  if (inFlight) return;
  inFlight = true;
  const clients = ids.map((id) => names.get(id)).filter((platform) => platform?.native);
  if (mode !== "balance") for (const client of clients) clientFeedback.set(client.id, "正在打开 " + client.name + "，核对今日免费权益…");
  message(mode === "balance" ? "正在核对余额和有效期…" : mode === "connect" ? "正在 Ego 打开平台官网…" : clients.length === 1 && ids.length === 1 ?
    clientFeedback.get(ids[0]) : "正在处理所选平台…");
  render();
  try {
    const response = await fetch("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Panel-Key": state.key },
      body: JSON.stringify({ mode: mode === "resume-confirm" ? "resume" : mode, ids, approved: true, screenshots,
        confirmSession: mode === "resume-confirm" }),
    });
    const report = await response.json();
    if (!response.ok) throw new Error(report.error || "操作未完成。");
    if (mode === "balance") {
      const count = report.balances.filter((row) => row.amount != null).length;
      const dates = report.balances.filter((row) => row.expires.length > 0).length;
      message(report.message || "已检查 " + report.balances.length + " 家，确认 " + count + " 家可用余额，读取到 " + dates + " 家的具体到期日期。");
      return;
    }
    lastResults = new Map(report.results.map((row) => [row.id, row]));
    const count = report.results.filter((row) => confirmed.has(row.status)).length;
    for (const client of clients) {
      const result = lastResults.get(client.id);
      const feedback = result ? (labels[result.status] || "待核对") +
        (result.amount == null ? "" : " · " + number.format(result.amount) + " " + client.unit) +
        (describeReceipt(result) ? "。 " + describeReceipt(result) : "") : report.message || "本次没有收到客户端的核对结果。";
      clientFeedback.set(client.id, feedback);
    }
    const singleClient = clients.length === 1 && ids.length === 1;
    message(report.message || (singleClient ? clientFeedback.get(ids[0]) : "") ||
      (mode === "disconnect" ? "面板绑定已断开。" :
      ("已处理 " + report.results.length + " 个平台，共核对到 " + count + " 个平台的当日权益。")));
  } catch (error) {
    if (mode !== "balance") for (const client of clients) clientFeedback.set(client.id, client.name + " 请求未完成。 " + error.message);
    message(error.message, true);
  }
  finally {
    inFlight = false;
    try { await refreshDashboard(); } catch (error) { message(error.message, true); render(); }
  }
}

async function copyDesktop(platform) {
  const instruction = "使用 AI 额度领取 Skill 检查 " + platform.name + "。" +
    "只在已安装的官方客户端查看今日免费权益（" + platform.description +
    "），核对是否已领取，领取后以官方提示为准并记录结果。";
  try {
    await navigator.clipboard.writeText(instruction);
    message("已复制 " + platform.name + " 的指令。请粘贴给豆包等本机助手运行。");
  } catch {
    message(instruction);
  }
}

$("confirm").addEventListener("close", () => {
  if ($("confirm").returnValue === "approve" && dialogAction) {
    act({ ...dialogAction, screenshots: !$("screenshot-row").hidden && $("screenshot").checked });
  }
  dialogAction = undefined;
});
$("select-all").addEventListener("input", (event) => {
  ownTab.clear();
  if (event.target.checked) {
    for (const platform of state.platforms) if (selectable(platform)) ownTab.add(platform.id);
  }
  render();
});
$("check").addEventListener("click", () => authorize("check", [...ownTab]));
$("claim").addEventListener("click", () => authorize("claim", [...ownTab]));
$("balance").addEventListener("click", () => authorize("balance", [...ownTab]));
$("resume").addEventListener("click", () => authorize("resume", state.pending));
$("resume-confirm").addEventListener("click", () => authorize("resume-confirm", state.pending));
$("daily-login").addEventListener("click", () => authorize("connect", loginCandidates()));
updateToolbar();
refreshDashboard().catch((error) => message(error.message, true));
const updates = new EventSource("/api/updates");
const refreshFromServer = () => refreshDashboard(true).catch(() => {});
updates.addEventListener("open", refreshFromServer);
updates.addEventListener("change", refreshFromServer);
