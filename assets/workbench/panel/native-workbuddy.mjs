import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, copyFile, mkdir, mkdtemp, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { byId } from "./platforms.mjs";

const execute = promisify(execFile);
const helperName = "WorkBuddy 领取助手.app";
const nativeDir = join(import.meta.dirname, "native");
const sources = ["workbuddy-matching.swift", "client-profiles.swift", "workbuddy.swift"].map((file) => join(nativeDir, file));
const info = join(nativeDir, "Info.plist");
const descriptions = {
  permission: "请在「系统设置 → 隐私与安全性 → 辅助功能」中添加并启用 local-data/WorkBuddy 领取助手.app。",
  unavailable: "未找到 /Applications 中的官方 WorkBuddy 客户端。",
  ready: "官方加油站显示今日礼包可领。",
  claimed: "官方加油站确认领取成功。",
  already: "官方加油站显示今天已领取。",
  automatic: "官方客户端显示今日权益已经发放。",
  ineligible: "官方客户端显示当前账号不适用或活动已结束。",
  login: "WorkBuddy 客户端要求登录，请在客户端完成。",
  verify: "WorkBuddy 客户端要求验证，请在客户端完成。",
  unconfirmed: "领取动作已尝试，暂未看到成功回执。下次先核对，暂不重复点击。",
  unknown: "没有找到可确认的 Buddy 加油站状态，请在 WorkBuddy 客户端查看。",
};
const stepDetails = {
  identity: "在标准目录找到了应用，但无法确认官方版本与签名。可从平台官方站安装对应版本。",
  app_launch: "已找到 WorkBuddy，但客户端未响应打开请求。",
  window_missing: "已打开 WorkBuddy，但没有找到客户端窗口。打开主窗口后可再试。",
  web_controls: "已打开 WorkBuddy，但当前界面没有暴露可定位领取入口的辅助功能控件。",
  entry_missing: "已读取 WorkBuddy 控件，但没有找到可打开的「Buddy 加油站」入口。",
  entry_press: "找到了「Buddy 加油站」，但该控件拒绝了打开操作。",
  station_panel: "已尝试打开「Buddy 加油站」，但没有看到「立即领取」或明确的已领回执。",
  reward_context: "找到了领取按钮，但无法确认它是 Buddy 加油站内可操作的今日礼包。",
  reward_press: "找到了今日礼包，但领取按钮拒绝了操作。",
};

export async function buildWorkBuddyHelper(dataDir) {
  const destination = join(dataDir, helperName);
  const binary = join(destination, "Contents", "MacOS", "workbuddy-helper");
  const sourceHash = createHash("sha256");
  for (const path of [...sources, info]) sourceHash.update(await readFile(path)).update("\0");
  const fingerprint = sourceHash.digest("hex");
  const fingerprintPath = join("Contents", "Resources", "source.sha256");
  try {
    await access(binary);
    if (await readFile(join(destination, fingerprintPath), "utf8") === fingerprint) return destination;
  } catch { /* Compile if the packaged helper source has changed. */ }
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const temporary = await mkdtemp(join(dataDir, ".native-build-"));
  const app = join(temporary, helperName);
  const executable = join(app, "Contents", "MacOS", "workbuddy-helper");
  const backup = join(temporary, "previous.app");
  let keepBackup = false;
  try {
    await mkdir(join(app, "Contents", "MacOS"), { recursive: true });
    await mkdir(join(app, "Contents", "Resources"));
    await copyFile(info, join(app, "Contents", "Info.plist"));
    await writeFile(join(app, fingerprintPath), fingerprint);
    await execute("/usr/bin/xcrun", ["swiftc", "-module-cache-path", join(temporary, "cache"),
      ...sources, "-o", executable], { timeout: 120_000, maxBuffer: 100_000 });
    await execute("/usr/bin/codesign", ["--force", "--sign", "-", app], { timeout: 15_000 });
    let replaced = false;
    try { await rename(destination, backup); replaced = true; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    try { await rename(app, destination); }
    catch (error) {
      if (replaced) {
        try { await rename(backup, destination); } catch { keepBackup = true; }
      }
      throw error;
    }
    return destination;
  } finally {
    if (!keepBackup) await rm(temporary, { recursive: true, force: true });
  }
}

export async function runWorkBuddy({ mode, dataDir, id = "workbuddy" }) {
  if (process.platform !== "darwin") return { status: "unavailable", detail: "此客户端入口适用于 macOS。" };
  let helper;
  try {
    helper = await buildWorkBuddyHelper(dataDir);
  } catch {
    return { status: "unavailable", detail: "无法构建本机助手。请确认 macOS 命令行工具和本目录权限。" };
  }
  const temporary = await mkdtemp(join(dataDir, ".native-request-"));
  const resultPath = join(temporary, "result.json");
  try {
    const args = ["--request", mode, id, resultPath];
    const options = { timeout: 48_000, maxBuffer: 16_000 };
    const binary = join(helper, "Contents", "MacOS", "workbuddy-helper");
    await execute(binary, args, options);
    let reply = JSON.parse(await readFile(resultPath, "utf8"));
    // This reply is emitted before opening a client, so retrying via the helper's own identity is safe.
    if (reply.status === "permission") {
      await unlink(resultPath);
      await execute("/usr/bin/open", ["-n", "-g", "-W", "-a", helper, "--args", ...args], options);
      reply = JSON.parse(await readFile(resultPath, "utf8"));
    }
    if ((mode === "probe" || mode === "detect") && reply.status === "available") return reply;
    if (mode === "balance" && ["balance", "unknown"].includes(reply.status)) {
      const status = ["identity", "app_launch"].includes(reply.phase) ? "unavailable" : reply.status;
      return { status, amount: reply.balanceAmount ?? null, expires: reply.expires, reason: reply.phase };
    }
    if (!Object.hasOwn(descriptions, reply.status)) {
      const status = mode === "claim" ? "unconfirmed" : "unknown";
      return { status, detail: descriptions[status] };
    }
    const validAmount = Number.isSafeInteger(reply.amount) && reply.amount > 0 && reply.amount <= 1_000_000;
    let detail = reply.status === "unknown" && Object.hasOwn(stepDetails, reply.phase) ?
      stepDetails[reply.phase] : descriptions[reply.status];
    const client = byId.get(id);
    if (reply.status === "unavailable") detail = "未在标准应用目录找到「" + client.name + "」。";
    if (id !== "workbuddy" && reply.status !== "permission") detail = detail
      .replaceAll("Buddy 加油站", client.rewardPage)
      .replaceAll("官方加油站", "官方福利页面").replaceAll("WorkBuddy", client.name);
    if (id === "qoder" && reply.status === "unknown" &&
        ["entry_missing", "station_panel", "reward_context"].includes(reply.phase)) {
      detail += " 官方活动限试用、个人付费或会员卡用户，当前账号资格尚未确认。";
    }
    if (id === "minimax" && reply.status === "unknown" && reply.phase === "station_panel") {
      detail = "已尝试打开 MiniMax 用量菜单。余额不足以核对今日发放，暂未找到领取入口或回执。";
    }
    return { status: reply.status, detail, amount: validAmount ? reply.amount : null };
  } catch {
    const status = mode === "claim" ? "unconfirmed" : mode === "balance" ? "unavailable" : "unknown";
    return { status, detail: descriptions[status] };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
