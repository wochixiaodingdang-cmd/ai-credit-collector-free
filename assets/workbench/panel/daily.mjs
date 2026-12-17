import { resolvePort, validSession } from "./session.mjs";
import { spawn } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { access, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isMain, workbenchDataDir } from "./entrypoint.mjs";
import { beijingDay, byId, dailyAction, platforms, servicePaused, supportedOnHost } from "./platforms.mjs";

const dataDir = workbenchDataDir();
const serverPath = join(import.meta.dirname, "server.mjs");
export function validApproval(approval, day) {
  const validDay = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value + "T");
  const finite = approval?.version === 1 && !Object.hasOwn(approval, "duration") &&
    validDay(approval.through) && day <= approval.through;
  const unlimited = approval?.version === 2 && approval.duration === "unlimited" && approval.through === null;
  return (finite || unlimited) && validDay(day) && validDay(approval.from) && day >= approval.from &&
    Array.isArray(approval.ids) && approval.ids.length > 0 && new Set(approval.ids).size === approval.ids.length &&
    approval.ids.every((id) => byId.has(id));
}

function approvalRevision(approval) {
  return createHash("sha256").update(JSON.stringify(approval ?? null)).digest("hex");
}

// Sharing the writer keeps the CLI and the dashboard on the same authorization rules.
export async function saveApproval(directory, input, options = {}) {
  if (input?.approved !== true) throw new Error("请先确认本次定时授权变更。");
  const path = join(directory, "daily-approval.json");
  if (options.checkRevision) {
    let current;
    try { current = JSON.parse(await readFile(path, "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (input.revision !== approvalRevision(current)) throw new Error("授权设置已变化，请关闭后重新打开设置。");
  }
  if (input.duration === "off") {
    try { await unlink(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
    return null;
  }
  const { from, through, ids, duration } = input;
  if (!["fixed", "unlimited"].includes(duration)) throw new Error("请选择授权期限。");
  const agreement = duration === "unlimited" ? { version: 2, duration, from, through, ids } :
    { version: 1, from, through, ids };
  if (!validApproval(agreement, from) || !ids.every((id) => supportedOnHost(byId.get(id)))) {
    throw new Error("请检查起止日期，并选择至少一个本机支持的平台。");
  }
  if (options.day && duration === "fixed" && through < options.day) throw new Error("结束日期不能早于今天。");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = path + "." + randomUUID();
  try {
    await writeFile(temporary, JSON.stringify(agreement) + "\n", { mode: 0o600, flag: "wx" });
    await rename(temporary, path);
  } finally { await unlink(temporary).catch(() => {}); }
  return agreement;
}


export async function runDaily({ ids, send, day }) {
  const results = new Map();
  const chosen = ids.filter((id) => byId.has(id)).map((id) => byId.get(id)).filter((platform) => {
    if (!servicePaused(platform, day)) return true;
    results.set(platform.id, { id: platform.id, status: "paused", amount: null });
    return false;
  });
  const batches = [];
  for (const mode of ["claim", "check"]) {
    const web = chosen.filter((platform) => !platform.desktop && dailyAction(platform) === mode);
    for (let offset = 0; offset < web.length; offset += 4) {
      batches.push({ mode, ids: web.slice(offset, offset + 4).map(({ id }) => id), web: true });
    }
  }
  for (const platform of chosen.filter((item) => item.native)) {
    batches.push({ mode: dailyAction(platform), ids: [platform.id], web: false });
  }

  let webHandoff = false;
  const record = (id, status, amount = null) => results.set(id, { id, status, amount });
  for (const batch of batches) {
    if (batch.web && webHandoff) {
      for (const id of batch.ids) record(id, "handoff");
      continue;
    }
    try {
      const response = await send({ mode: batch.mode, ids: batch.ids, approved: true, screenshots: false });
      if (batch.web && response.pending?.length) webHandoff = true;
      for (const id of batch.ids) {
        const row = response.results?.find((item) => item.id === id && item.day === day);
        if (row) record(id, row.status, row.amount ?? null);
        else record(id, webHandoff && batch.web ? "handoff" : "runner-error");
      }
    } catch (error) {
      for (const id of batch.ids) record(id, error.status === 409 ? "busy" : "runner-error");
    }
  }
  return { day, results: ids.flatMap((id) => results.has(id) ? [results.get(id)] : []) };
}

export async function readDailyStatus(directory, day) {
  const readJSON = async (filename) => {
    try { return JSON.parse(await readFile(join(directory, filename), "utf8")); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
  };
  const [approval, report, ledger] = await Promise.all([
    readJSON("daily-approval.json"), readJSON(join("daily-runs", day + ".json")), readJSON("records.json"),
  ]);
  const results = new Map((report?.results || []).filter(({ id }) => byId.has(id)).map((row) => [row.id, row]));
  const current = new Map();
  for (const row of ledger?.records || []) {
    if (row.day !== day || !byId.has(row.id)) continue;
    results.delete(row.id);
    if (row.binding === ledger.accounts?.[row.id]?.binding && !current.has(row.id)) {
      current.set(row.id, { id: row.id, status: row.status, amount: row.amount ?? null });
    }
  }
  for (const [id, row] of current) results.set(id, row);
  for (const platform of platforms) {
    if (results.has(platform.id) && servicePaused(platform, day) &&
        !["claimed", "already", "automatic"].includes(results.get(platform.id)?.status)) {
      results.set(platform.id, { id: platform.id, status: "paused", amount: null });
    }
  }
  const today = results.size > 0 ? { day, results: platforms.flatMap(({ id }) => results.has(id) ? [results.get(id)] : []) } : null;
  const trial = approval && validApproval(approval, approval.from) ? {
    from: approval.from, through: approval.through, unlimited: approval.duration === "unlimited",
    ids: approval.ids, count: approval.ids.length, active: validApproval(approval, day),
  } : null;
  return { trial, today, revision: approvalRevision(approval) };
}

let temporaryPanel;
async function panelAccess(port, temporary = false) {
  const origin = "http://127.0.0.1:" + port;
  const session = async () => {
    const response = await fetch(origin + "/api/session", { redirect: "error", signal: AbortSignal.timeout(2000) });
    if (!response.ok) throw new Error("当前端口上的工作台需要先更新。");
    const result = await response.json();
    if (!validSession(result)) throw new Error("端口上的工作台版本或服务不匹配，已停止本次操作。");
    return result.key;
  };
  let key;
  try { key = await session(); }
  catch (error) {
    if (error.cause?.code !== "ECONNREFUSED") throw error;
    if (temporary) {
      // Windows PowerShell may wait for a detached descendant indefinitely.
      // Own only a panel created by this batch, never one already running.
      const { createPanel } = await import("./server.mjs");
      temporaryPanel = createPanel({ dataDir });
      await new Promise((resolve, reject) => {
        temporaryPanel.once("error", reject);
        temporaryPanel.listen(port, "127.0.0.1", resolve);
      });
      key = await session();
    } else {
      const env = { ...process.env, CREDIT_DATA_DIR: dataDir };
      const installed = join(homedir(), ".local", "bin", "ego-browser");
      try { await access(installed); env.EGO_BROWSER_BIN ||= installed; } catch { /* Use the configured PATH. */ }
      const child = spawn(process.execPath, [serverPath, "--port", String(port)], { detached: true, windowsHide: true, stdio: "ignore", env });
      child.unref();
      for (let attempt = 0; attempt < 16; attempt++) {
        await delay(250);
        try { key = await session(); break; }
        catch (retry) { if (retry.cause?.code !== "ECONNREFUSED") throw retry; }
      }
    }
    if (!key) throw new Error("本机工作台未能启动。");
  }
  const headers = { Origin: origin, "X-Panel-Key": key };
  const send = async (body) => {
    const response = await fetch(origin + "/api/action", {
      method: "POST", redirect: "error", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(245_000),
    });
    const report = await response.json();
    if (!response.ok) throw Object.assign(new Error(report.error || "工作台操作未完成。"), { status: response.status });
    return report;
  };
  const notify = () => fetch(origin + "/api/daily/refresh", {
    method: "POST", redirect: "error", headers, signal: AbortSignal.timeout(2000),
  });
  return { send, notify };
}

async function main([command = "plan", ...args]) {
  if (args.some((word) => word !== "--approved" && word !== "--unlimited" && !/^--(?:ids|from|through|port)=/.test(word)) ||
      args.filter((word) => word.startsWith("--ids=")).length > 1) {
    throw new Error("参数格式无效。平台范围请写为 --ids=平台ID,平台ID。");
  }
  const unlimited = args.includes("--unlimited");
  if (unlimited && (command !== "authorize" || !args.some((a) => a.startsWith("--ids=")) ||
      args.some((a) => a.startsWith("--through=")))) throw new Error("长期授权仅用于 authorize，请明确指定平台且不要同时指定结束日期。");
  const arg = (name) => args.find((word) => word.startsWith(name + "="))?.split("=").slice(1).join("=");
  const hostPlatforms = platforms.filter((platform) => supportedOnHost(platform));
  const list = arg("--ids");
  const ids = list === undefined ? hostPlatforms.map(({ id }) => id) : list.split(",").map((id) => id.trim());
  if (list !== undefined && (!["plan", "run", "authorize"].includes(command) ||
      new Set(ids).size !== ids.length || ids.some((id) => !hostPlatforms.some((platform) => platform.id === id)))) {
    throw new Error("请用 --ids=平台ID,平台ID 选择本机支持的平台，ID 可通过 plan 查看。");
  }
  const day = beijingDay();
  const port = Number(arg("--port") ?? 4373);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("本机端口无效。");
  const approvalFile = join(dataDir, "daily-approval.json");
  if (command === "plan") {
    return console.log(JSON.stringify(ids.map((id) => {
      const item = byId.get(id);
      return {
        id, name: item.name, surface: item.desktop ? "desktop" : "web",
        action: servicePaused(item, day) ? "paused" : dailyAction(item),
      };
    })));
  }
  if (command === "authorize") {
    if (!args.includes("--approved")) throw new Error("请先确认用户授权的范围和时段。");
    const agreement = await saveApproval(dataDir, { approved: true, ids, from: arg("--from"),
      duration: unlimited ? "unlimited" : "fixed", through: unlimited ? null : arg("--through") });
    return console.log(JSON.stringify({ authorized: true, unlimited, from: agreement.from, through: agreement.through, count: ids.length }));
  }
  if (command === "status") return console.log(JSON.stringify(await readDailyStatus(dataDir, day)));
  const scheduled = command === "scheduled";
  if (!scheduled && (command !== "run" || !args.includes("--approved"))) throw new Error("请确认本次实测范围。");
  let selected = ids;
  if (scheduled) {
    let permission;
    try { permission = JSON.parse(await readFile(approvalFile, "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (!validApproval(permission, day)) return console.log(JSON.stringify({ day, status: "outside-approved-dates" }));
    selected = permission.ids.filter((id) => supportedOnHost(byId.get(id)));
    if (!selected.length) return console.log(JSON.stringify({ day, status: "no-supported-platforms" }));
  }
  const progress = scheduled && process.env.CREDIT_DAILY_PROGRESS === "1";
  const { send, notify } = await panelAccess(await resolvePort(arg("--port")), scheduled && process.platform === "win32");
  const directory = join(dataDir, "daily-runs");
  const reportPath = join(directory, day + ".json");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (scheduled) {
    // Reserve before visiting a provider so a duplicate trigger never starts a second run.
    try { await writeFile(join(directory, day + ".scheduled"), day, { flag: "wx", mode: 0o600 }); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      return console.log(JSON.stringify({ day, status: "already-run" }));
    }
  }
  const report = await runDaily({ ids: selected, day, send: (batch) => {
    if (progress) console.log(">> 正在处理 " + batch.ids.map((id) => byId.get(id).name).join("、"));
    return send(batch);
  } });
  const temporary = reportPath + "." + process.pid;
  await writeFile(temporary, JSON.stringify(report) + "\n", { mode: 0o600, flag: "wx" });
  await rename(temporary, reportPath);
  await notify().catch(() => {}); // A failed notification does not invalidate the saved report.
  if (progress) {
    for (const row of report.results) {
      const { name, unit } = byId.get(row.id);
      Object.assign(row, { name, unit });
    }
  }
  console.log(JSON.stringify(report));
  if (report.results.every((result) => ["runner-error", "busy", "unavailable"].includes(result.status))) {
    process.exitCode = 2;
  }
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2))
    .catch((error) => { console.error(error.message); process.exitCode = 1; })
    .finally(() => {
      if (temporaryPanel?.listening) {
        temporaryPanel.close();
        temporaryPanel.closeAllConnections();
      }
    });
}
