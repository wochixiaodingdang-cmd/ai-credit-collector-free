import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { balanceSnapshot, expiryRules } from "./balances.mjs";
import { readDailyStatus, saveApproval } from "./daily.mjs";
import { isMain, workbenchDataDir } from "./entrypoint.mjs";
import { runWorkBuddy } from "./native-workbuddy.mjs";
import { runWindowsClient } from "./windows-client.mjs";
import { beijingDay, byId, platformForDay, platforms, rewardCycle, servicePaused, supportedOnHost } from "./platforms.mjs";

const defaultDataDir = workbenchDataDir();
import { createNews } from "./news.mjs";
import { release } from "./session.mjs";
const flagMatch = /^(claimed|already|automatic)$/;
const accepted = new Set([
  "claimed", "already", "automatic", "ready", "login", "verify", "unknown", "unconfirmed",
]);
const publicFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/news.js", ["news.js", "application/javascript; charset=utf-8"]],
  ["/app.js", ["app.js", "application/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
]);
const runtimeError = "Ego 执行未完成。可先打开 Ego 确认浏览器可用，再从面板核对结果。";
const unverifiedLogin = "上次检测到页面跳转或登录入口，尚未确认会话失效。";

export function egoCommand(executable, system = process.platform) {
  if (system !== "win32") return { file: executable, args: ["nodejs"], options: {} };
  // cmd resolves executable and batch shims. The script itself always goes through stdin.
  if (/["%\r\n\0]/.test(executable)) throw new Error("Ego 的 Windows 可执行文件路径包含不支持的字符。");
  return {
    file: process.env.ComSpec || "cmd.exe",
    args: ["/d", "/v:off", "/s", "/c", '""' + executable + '" nodejs"'],
    options: { windowsHide: true, windowsVerbatimArguments: true },
  };
}

export async function runEgo(input, executable = "ego-browser") {
  const script = await readFile(join(import.meta.dirname, "ego-workflow.js"), "utf8");
  const webPlatforms = platforms.filter((platform) => !platform.desktop)
    .map((platform) => platformForDay(platform, input.day));
  const code = "const input = " + JSON.stringify({ ...input, webPlatforms }) + ";\n" + script;
  return new Promise((resolveRun) => {
    const { file, args, options } = egoCommand(executable);
    const child = spawn(file, args, { ...options, stdio: ["pipe", "pipe", "pipe"] });
    const prefix = "CREDIT_COLLECTOR_RESULT ";
    let result;
    const timer = setTimeout(() => child.kill(), 230_000);
    // Current Ego builds write SDK console output to stderr. Discard any other CLI diagnostics.
    for (const stream of [child.stdout, child.stderr]) {
      let pending = "";
      stream.setEncoding("utf8").on("data", (chunk) => {
        pending += chunk;
        const lines = pending.split("\n");
        pending = lines.pop();
        if (pending.length > 32_768) pending = "";
        for (const line of lines) {
          if (!line.startsWith(prefix)) continue;
          try { result = JSON.parse(line.slice(prefix.length)); } catch { /* Return a generic execution error. */ }
        }
      });
    }
    child.once("error", () => {
      clearTimeout(timer);
      resolveRun({ error: "无法启动 Ego CLI。请确认 ego-browser 已安装并可从终端运行。" });
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolveRun(code === 0 && result ? result : { error: runtimeError });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(code, "utf8");
  });
}

function normalizeResults(results, ids, screenshots) {
  const indexed = new Map((Array.isArray(results) ? results : []).map((row) => [row.id, row]));
  return ids.map((id) => {
    const row = indexed.get(id);
    if (!row || !accepted.has(row.status)) {
      return { id, status: "unknown", detail: "Ego 未返回可核对的状态。", amount: null };
    }
    const amount = Number.isSafeInteger(row.amount) && row.amount >= 0 && row.amount <= 1_000_000 ? row.amount : null;
    const detail = typeof row.detail === "string" && row.detail.length <= 140 ? row.detail : "请核对官方页面。";
    const authEvidence = row.status === "login" && row.authEvidence === "official_login" ? row.authEvidence : undefined;
    if (row.status === "login" && !authEvidence) {
      return { id, status: "unknown", detail: unverifiedLogin, amount: null };
    }
    return { id, status: row.status, detail, amount, evidence: screenshots[id] && row.evidence === true, authEvidence,
      sessionEvidence: row.status !== "login" && row.sessionEvidence === "account_interface" ? row.sessionEvidence : undefined };
  });
}

function emptyStore() {
  return { accounts: {}, records: [], pending: [], attempts: {}, balances: {} };
}

function mergeReceipt(previous, current) {
  const verified = flagMatch.test(current.status);
  const keepPrevious = previous && (
    (flagMatch.test(previous.status) && (!verified || (previous.status === "claimed" && current.status !== "claimed"))) ||
    (previous.status === "unconfirmed" && !verified && current.status !== "unconfirmed")
  );
  if (!keepPrevious) return current;
  return {
    ...previous,
    amount: previous.amount ?? (verified ? current.amount : null),
    proof: previous.proof || (verified ? current.proof : undefined),
    review: { at: current.at, status: current.status, detail: current.detail },
  };
}

function rememberUserLogin(state, ids, at) {
  for (const id of ids) {
    const account = state.accounts[id];
    state.accounts[id] = {
      status: "connected", source: "user", at,
      binding: account?.binding || randomBytes(8).toString("hex"),
    };
  }
}

async function getBody(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > 8192) throw new Error("请求太长。");
  }
  try { return JSON.parse(body); } catch { throw new Error("无效的请求。"); }
}

function sameKey(a, b) {
  return typeof a === "string" && a.length === b.length &&
    Buffer.byteLength(a) === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export function createPanel({
  dataDir = defaultDataDir,
  runner = (input) => runEgo(input, process.env.EGO_BROWSER_BIN || "ego-browser"),
  desktopRunner = process.platform === "win32" ? runWindowsClient : runWorkBuddy,
  clock = () => new Date(),
} = {}) {
  const news = createNews({dataDir,clock});
  const key = randomBytes(32).toString("hex");
  const statePath = join(dataDir, "records.json");
  const evidenceDir = join(dataDir, "evidence");
  const updates = new Set();
  let busy = false;

  function notifyChange(source) {
    for (const stream of updates) {
      if (stream.writableLength > 8192) stream.destroy();
      else stream.write("event: change\ndata: " + source + "\n\n");
    }
  }

  async function load() {
    try {
      const state = JSON.parse(await readFile(statePath, "utf8"));
      state.attempts ||= {};
      state.balances ||= {};
      state.pending = state.pending.filter((id) => byId.has(id));
      for (const account of Object.values(state.accounts)) {
        if (account.status === "login" && account.authEvidence !== "official_login") account.status = "unknown";
      }
      state.records = state.records.map((row) => row.status === "login" && row.mode !== "desktop" && row.authEvidence !== "official_login" ?
        { ...row, status: "unknown", detail: unverifiedLogin } : row);
      return state;
    }
    catch (error) { if (error.code === "ENOENT") return emptyStore(); throw error; }
  }

  async function save(state) {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const temporary = statePath + "." + randomBytes(6).toString("hex") + ".tmp";
    try {
      await writeFile(temporary, JSON.stringify(state, null, 2) + "\n", { mode: 0o600, flag: "wx" });
      await rename(temporary, statePath);
    } finally {
      await unlink(temporary).catch(() => {});
    }
  }

  async function desktopClaim(state, id, mode, day, at, cycle) {
    const matching = (row) => row.id === id && (row.cycle || row.day) === cycle;
    const previous = state.records.find(matching);
    if (mode === "claim" && flagMatch.test(previous?.status)) {
      return { ...previous, day, status: previous.status === "automatic" ? "automatic" : "already",
        detail: "本轮已有确认记录，已使用本地回执。" };
    }
    const uncertain = state.attempts[id]?.day === cycle || previous?.status === "unconfirmed";
    const step = mode === "claim" && !uncertain && !byId.get(id).verifyOnly ? "claim" : "check";
    if (step === "claim") {
      state.attempts[id] = { day: cycle };
      await save(state);
    }
    const allowed = new Set(["claimed", "already", "automatic", "ready", "login", "verify", "permission",
      "unavailable", "ineligible", "unknown", "unconfirmed"]);
    const noReceipt = "上次领取尚未确认到账。请在官方客户端核对今日记录。";
    let result;
    try { result = await desktopRunner({ id, mode: step, dataDir }); } catch { /* The helper may have submitted an action. */ }
    if (!allowed.has(result?.status) || (step === "check" && result.status === "claimed")) {
      result = step === "claim" ? { status: "unconfirmed", detail: noReceipt } :
        { status: "unknown", detail: "本机助手未返回可核对的状态。" };
    }
    if (uncertain && result.status === "ready") result = { status: "unconfirmed", detail: noReceipt };
    const verified = flagMatch.test(result.status);
    const amount = verified && Number.isSafeInteger(result.amount) && result.amount > 0 && result.amount <= 1_000_000 ?
      result.amount : verified ? previous?.amount ?? null : null;
    if (verified || (step === "claim" && result.status !== "unconfirmed")) delete state.attempts[id];
    const record = mergeReceipt(previous, { id, day, at, cycle, mode: "desktop",
      status: result.status, detail: result.detail, amount });
    state.records = [record, ...state.records.filter((row) => !matching(row))];
    await save(state);
    return { ...record, day };
  }

  async function refreshBalances(state, selected, webIds, day, at) {
    const results = new Map();
    const remember = (id, result) => {
      const snapshot = balanceSnapshot(result, { id, day, at, binding: state.accounts[id]?.binding });
      state.balances[id] = snapshot;
      const { binding, ...resultView } = snapshot;
      results.set(id, resultView);
    };
    const available = webIds.filter((id) => {
      if (!servicePaused(byId.get(id), day)) return true;
      remember(id, { status: "paused" });
      return false;
    });
    let message;
    for (let start = 0; start < available.length; start += 5) {
      const batch = available.slice(start, start + 5);
      const outcome = await runner({
        mode: "balance", day, platforms: batch.map((id) => platformForDay(byId.get(id), day)),
      }).catch(() => ({ error: runtimeError }));
      if (outcome.awaitingLogin) {
        message = "Ego 仍在由你操作。返回工作台后可以重新核对网页余额。";
        break;
      }
      const indexed = new Map((outcome.results || []).map((row) => [row.id, row]));
      for (const id of batch) remember(id, indexed.get(id) || { status: "unavailable" });
      await save(state);
    }
    for (const id of selected.filter((id) => byId.get(id).native)) {
      const result = await desktopRunner({ id, mode: "balance", dataDir })
        .catch(() => ({ status: "unavailable" }));
      remember(id, result);
    }
    await save(state);
    return { pending: state.pending, balances: selected.map((id) => results.get(id)).filter(Boolean), message };
  }

  async function act(body, now) {
    const state = await load();
    const mode = body.mode;
    const selected = [...new Set(Array.isArray(body.ids) ? body.ids : [])]
      .filter((id) => typeof id === "string" && byId.has(id));
    const webIds = selected.filter((id) => !byId.get(id).desktop);
    const nativeIds = ["check", "claim"].includes(mode) ? selected.filter((id) => byId.get(id).native) : [];
    const native = nativeIds.length > 0;
    const day = beijingDay(now);
    const at = now.toISOString();

    if (mode === "balance") {
      if (!selected.length || body.approved !== true) throw new Error("请选择要核对余额和有效期的平台并确认本轮范围。");
      if (webIds.length && state.pending.length) throw new Error("请先从 Ego 的官网页面返回工作台。");
      return refreshBalances(state, selected, webIds, day, at);
    }

    if (mode === "confirm-session") {
      if (!webIds.length || body.approved !== true) throw new Error("请选择你已在官网确认登录的平台。");
      rememberUserLogin(state, webIds, at);
      await save(state);
      return { pending: state.pending, results: [], message: "已记录你确认的官网登录状态。" };
    }

    if (mode === "desktop") {
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const platform = ids.length === 1 && byId.get(ids[0]);
      const statuses = {
        claimed: "官方客户端显示领取成功。", already: "官方客户端显示本周期已领。",
        login: "官方客户端要求登录。", verify: "官方客户端要求验证。", unknown: "官方客户端暂无明确结果。",
      };
      if (!platform?.desktop || body.approved !== true || !Object.hasOwn(statuses, body.status)) {
        throw new Error("请提供已确认的官方客户端结果。");
      }
      const amount = body.amount ?? null;
      if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || amount > 1_000_000)) {
        throw new Error("客户端额度金额无效。");
      }
      const cycle = rewardCycle(platform.id, now);
      const matching = (row) => row.id === platform.id && (row.cycle || row.day) === cycle;
      const previous = state.records.find(matching);
      if (previous && flagMatch.test(previous.status)) return { pending: state.pending, results: [previous] };
      const record = { id: platform.id, day, at: now.toISOString(), cycle, mode, status: body.status,
        detail: statuses[body.status], amount: flagMatch.test(body.status) ? amount : null };
      state.records = [record, ...state.records.filter((row) => !matching(row))];
      if (flagMatch.test(record.status)) delete state.attempts[record.id];
      await save(state);
      return { pending: state.pending, results: [record] };
    }

    if (mode === "disconnect") {
      if (webIds.length !== 1 || body.approved !== true) throw new Error("请确认要断开的账户。");
      if (state.pending.length) throw new Error("请先从 Ego 的官网页面返回工作台。");
      delete state.accounts[webIds[0]];
      delete state.balances[webIds[0]];
      if (state.attempts) delete state.attempts[webIds[0]];
      await save(state);
      return { pending: state.pending, results: [] };
    }
    if (!["connect", "check", "claim", "resume"].includes(mode)) throw new Error("未知操作。");
    if (body.approved !== true) throw new Error("请确认本次所选平台和操作范围。");
    const ids = mode === "resume" ? state.pending : webIds;
    if (!ids.length && !native) throw new Error("请选择至少一个待操作的平台。");
    if (state.pending.length && mode !== "resume" && (!native || ids.length > 0)) {
      return { pending: state.pending, results: [], message: "Ego 已打开官网。若已登录，直接返回工作台核对。" };
    }
    if (mode === "connect") {
      const available = ids.filter((id) => !servicePaused(byId.get(id), day));
      if (!available.length) throw new Error("所选平台已公告暂停服务。");
      if (available.length > 8) throw new Error("Ego 登录交接每批支持 8 家，请分批连接。");
      const outcome = await runner({ mode, platforms: available.map((id) => platformForDay(byId.get(id), day)) });
      if (outcome.error) throw new Error(outcome.error);
      if (!outcome.awaitingLogin) throw new Error(runtimeError);
      state.pending = available;
      await save(state);
      return { pending: available, results: [], message: "Ego 已打开官网。若已登录，直接返回工作台核对。" };
    }
    if (mode === "resume" && body.confirmSession === true) {
      rememberUserLogin(state, ids, at);
      await save(state);
    }

    const binding = (id) => state.accounts[id]?.binding;
    const sameDay = (id) => state.records.find((row) => row.id === id && row.day === day && row.binding === binding(id));
    const attempted = (id) => state.attempts[id]?.day === day && state.attempts[id]?.binding === binding(id);
    const earlier = new Map();
    for (const id of nativeIds) earlier.set(id, await desktopClaim(state, id, mode, day, at, rewardCycle(id, now)));
    const orderedResults = () => (native ? selected : ids).map((id) => earlier.get(id)).filter(Boolean);
    const groups = new Map();
    for (const id of ids) {
      const platform = byId.get(id);
      if (servicePaused(platform, day)) {
        earlier.set(id, { id, day, at, mode, status: "paused", detail: platform.pauseReason, amount: null });
        continue;
      }
      const previous = sameDay(id);
      if (mode === "claim" && previous && flagMatch.test(previous.status)) {
        earlier.set(id, {
          ...previous, status: previous.status === "automatic" ? "automatic" : "already",
          detail: "今天已核对到账，已使用本地记录。",
        });
        continue;
      }
      const step = mode === "claim" && previous?.status !== "unconfirmed" && !attempted(id) ? "claim" : "check";
      const group = groups.get(step) || [];
      group.push(id);
      groups.set(step, group);
    }

    const batches = [...groups].flatMap(([step, members]) => {
      const tasks = [];
      for (let start = 0; start < members.length; start += 5) tasks.push([step, members.slice(start, start + 5)]);
      return tasks;
    });
    for (const [step, batch] of batches) {
      const paths = {};
      const names = {};
      if (body.screenshots === true) {
        await mkdir(evidenceDir, { recursive: true, mode: 0o700 });
        for (const id of batch) {
          names[id] = [day, id, randomBytes(5).toString("hex")].join("_") + ".png";
          paths[id] = join(evidenceDir, names[id]);
        }
      }
      if (step === "claim") {
        for (const id of batch) {
          state.accounts[id] ||= { status: "unknown" };
          state.accounts[id].binding ||= randomBytes(8).toString("hex");
          state.attempts[id] = { day, binding: binding(id) };
        }
        await save(state);
      }
      const outcome = await runner({
        mode: step, resume: mode === "resume", day, platforms: batch.map((id) => platformForDay(byId.get(id), day)),
        screenshots: body.screenshots === true ? paths : null,
      }).catch((error) => {
        if (!native) throw error;
        return { error: runtimeError };
      });
      if (outcome.awaitingLogin) {
        if (step === "claim") for (const id of batch) delete state.attempts[id];
        state.pending = ids;
        await save(state);
        return { pending: ids, results: orderedResults(), message: "Ego 仍在由你操作。核对现有会话后，可返回工作台继续。" };
      }
      if (outcome.error) {
        if (!native) throw new Error(outcome.error);
        return { pending: state.pending, results: orderedResults(), message: outcome.error };
      }
      for (const raw of normalizeResults(outcome.results, batch, paths)) {
        const previous = sameDay(raw.id);
        const { evidence, ...rest } = raw;
        const record = { ...rest, day, at, mode, binding: binding(raw.id) || randomBytes(8).toString("hex") };
        if (evidence) record.proof = names[raw.id];
        if (flagMatch.test(record.status)) {
          record.amount ??= previous?.amount ?? null;
          record.proof ||= previous?.proof;
        }
        if (mode === "claim" && step === "check" && record.status === "ready") {
          record.status = "unconfirmed";
          record.detail = "上次已触发领取但未确认到账。请在官网检查记录，再决定是否手动补领。";
        }
        const account = state.accounts[raw.id];
        const provedConnection = raw.sessionEvidence === "account_interface" ||
          ["ready", "claimed", "already", "automatic"].includes(raw.status);
        if (record.status === "login") {
          state.accounts[raw.id] = { status: "login", at, binding: record.binding, authEvidence: record.authEvidence };
        } else if (provedConnection) {
          state.accounts[raw.id] = { status: "connected", source: "site", at, binding: record.binding };
        } else if (account?.status !== "connected") {
          state.accounts[raw.id] = { status: record.status === "verify" ? "verify" : "unknown", at, binding: record.binding };
        }
        if ((step === "claim" && !["unconfirmed", "verify"].includes(record.status)) || flagMatch.test(record.status)) {
          delete state.attempts[raw.id];
        }
        const saved = mergeReceipt(previous, record);
        state.records = [saved, ...state.records.filter((row) => !(row.id === raw.id && row.day === day && row.binding === record.binding))];
        earlier.set(raw.id, saved);
      }
      state.pending = [];
      await save(state);
    }
    return { pending: state.pending, results: orderedResults() };
  }

  const server = createServer(async (request, response) => {
    const port = server.address()?.port;
    const expectedHost = "127.0.0.1:" + port;
    const origin = "http://" + expectedHost;
    response.setHeader("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "no-store");
    const json = (code, value) => {
      response.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(value));
    };
    if (request.headers.host !== expectedHost || (request.headers.origin && request.headers.origin !== origin)) {
      return json(403, { error: "请使用本机面板地址。" });
    }
    const pathname = new URL(request.url, origin).pathname;
    const authorized = () => request.headers.origin === origin && sameKey(request.headers["x-panel-key"], key);
    try {
      if (request.method === "GET" && publicFiles.has(pathname)) {
        const [file, type] = publicFiles.get(pathname);
        const data = await readFile(join(import.meta.dirname, "public", file));
        response.writeHead(200, { "Content-Type": type });
        response.end(data);
      } else if (request.method === "GET" && pathname === "/api/state") {
        const state = await load();
        const day = beijingDay(clock());
        json(200, { ...state, key, release, platforms: platforms.map((platform) => ({
          ...platformForDay(platform, day), supported: supportedOnHost(platform), expiryRule: expiryRules[platform.id],
        })), day, busy,
          accounts: Object.fromEntries(Object.entries(state.accounts).filter(([id]) => byId.has(id))),
          attempts: Object.fromEntries(Object.entries(state.attempts).filter(([id]) => byId.has(id))),
          balances: Object.fromEntries(Object.entries(state.balances).filter(([id, snapshot]) =>
            byId.has(id) && snapshot.binding === state.accounts[id]?.binding)),
          records: state.records.filter(({ id }) => byId.has(id)) });
      } else if (request.method === "GET" && pathname === "/api/news") {
        json(200, await news.status());
      } else if (request.method === "POST" && pathname === "/api/news") {
        if (!authorized() || !/^application\/json(?:;|$)/i.test(request.headers["content-type"] || "")) {
          return json(403, { error: "请从本机面板发起操作。" });
        }
        const body = await getBody(request);
        if (typeof body?.enabled === "boolean") {
          await news.configure(body.enabled);
          return json(200, await news.status());
        }
        if (body?.refresh !== true) return json(400, {error:"新闻选项无效。"});
        json(200, await news.refresh());
      } else if (request.method === "GET" && pathname === "/api/session") {
        json(200, { service: "credit-collector", release, key });
      } else if (request.method === "GET" && pathname === "/api/daily") {
        json(200, await readDailyStatus(dataDir, beijingDay(clock())));
      } else if (request.method === "GET" && pathname === "/api/updates") {
        response.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        response.write(": connected\n\n");
        updates.add(response);
        response.once("close", () => updates.delete(response));
      } else if (request.method === "POST" && pathname === "/api/daily/approval") {
        if (!authorized() || !/^application\/json(?:;|$)/i.test(request.headers["content-type"] || "")) {
          return json(403, { error: "请从本机面板发起操作。" });
        }
        if (busy) return json(409, { error: "工作台正在执行操作，请稍后再保存。" });
        busy = true;
        try {
          await saveApproval(dataDir, await getBody(request), { checkRevision: true, day: beijingDay(clock()) });
          json(200, { saved: true });
          notifyChange("daily");
        } catch (error) {
          json(400, { error: error.code || error instanceof SyntaxError ? "保存失败，请检查本机授权文件。" : error.message });
        } finally { busy = false; }

      } else if (request.method === "POST" && pathname === "/api/daily/refresh") {
        if (!authorized()) return json(403, { error: "请从本机面板发起操作。" });
        notifyChange("daily");
        response.writeHead(204).end();
      } else if (request.method === "GET" && pathname.startsWith("/proof/")) {
        const file = pathname.slice(7);
        if (!/^\d{4}-\d{2}-\d{2}_[a-z]+_[a-f0-9]{10}\.png$/.test(file)) return json(404, { error: "凭证不存在。" });
        const data = await readFile(join(evidenceDir, file));
        response.writeHead(200, { "Content-Type": "image/png" });
        response.end(data);
      } else if (request.method === "POST" && pathname === "/api/action") {
        if (!authorized() ||
            !/^application\/json(?:;|$)/i.test(request.headers["content-type"] || "")) {
          return json(403, { error: "请从本机面板发起操作。" });
        }
        if (busy) return json(409, { error: "工作台正在处理上一项操作。" });
        busy = true;
        try {
          const body = await getBody(request);
          if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("无效的请求。");
          json(200, await act(body, clock()));
        } catch (error) {
          json(400, { error: error.code ? "操作暂时失败，请检查本机数据目录权限。" : error.message });
        } finally {
          busy = false;
          notifyChange("action");
        }
      } else {
        json(404, { error: "页面不存在。" });
      }
    } catch (error) {
      json(error.code === "ENOENT" ? 404 : 500, { error: "暂时无法读取本地数据。" });
    }
  });
  return server;
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = args.indexOf("--port");
  const port = flag === -1 ? 4373 : Number(args[flag + 1]);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("请指定 0 到 65535 之间的端口。");
  const server = createPanel({ dataDir: process.env.CREDIT_DATA_DIR ? resolve(process.env.CREDIT_DATA_DIR) : defaultDataDir });
  server.on("error", (error) => {
    console.error(error.code === "EADDRINUSE" ? "面板端口已被占用。可添加 --port 4374 后重试。" : "面板启动失败。");
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => console.log("AI 额度工作台  http://127.0.0.1:" + server.address().port));
}
