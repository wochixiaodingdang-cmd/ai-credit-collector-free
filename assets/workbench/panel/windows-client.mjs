import { execFile } from "node:child_process";
import { win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { byId } from "./platforms.mjs";

const execute = promisify(execFile);
const script = new URL("./windows/client.ps1", import.meta.url);
const processScript = new URL("./windows/client-procs.ps1", import.meta.url);
const powershell = win32.join(process.env.SystemRoot || "C:\\Windows",
  "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const modes = new Set(["check", "claim", "balance", "detect", "probe"]);
const details = {
  ready: "官方客户端显示今日礼包可领。",
  claimed: "官方客户端确认今日礼包已领取。",
  already: "官方客户端显示本轮已领。",
  login: "请在官方客户端完成登录。",
  verify: "请在官方客户端完成验证。",
  permission: "无法访问客户端控件。请在同一 Windows 用户会话中，用普通权限打开工作台和客户端。",
  unavailable: "未在 Windows 安装目录找到可验证的官方客户端，可从工作台打开官方下载。",
  unconfirmed: "本轮领取尚无回执。下轮会先核对，避免重复领取。",
  unknown: "暂未从官方客户端读到今日礼包或到账状态。",
};

const reasonDetails = {
  publisher: "已发现应用，但其 Windows 签名或发布者无法验证。",
  session: "当前 Windows 会话没有可操作桌面。请在用户登录后运行。",
  client_window: "已识别客户端，但未找到可操作的主窗口。请打开主窗口后再核对。",
  client_control: "官方客户端显示了目标控件，但 Windows 无法通过辅助功能操作它。",
  workbuddy_accessibility: "WorkBuddy 未公开可读取的界面。请从托盘完全退出 WorkBuddy，再从工作台执行「核对」。",
  client_accessibility: "客户端未公开可读取的界面。请完全退出该客户端，再从工作台执行「核对」。",
};

// 进程名来自 windows/reward.ps1 的 Get-CreditProfile。
const clientProcessNames = {
  workbuddy: ["WorkBuddy", "WorkBuddy-app"],
  lobsterai: ["LobsterAI"],
};

function processList(names) {
  return names.join(",");
}

// -Close only requests a normal window close.
async function clientProcesses(names, close = false) {
  const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
    "-File", fileURLToPath(processScript), "-Names", processList(names)];
  if (close) args.push("-Close");
  const { stdout } = await execute(powershell, args, { timeout: 25_000, maxBuffer: 4_000, windowsHide: true });
  return JSON.parse(stdout.trim());
}

export async function runWindowsClient({ id, mode }) {
  if (!["workbuddy", "lobsterai"].includes(id) || !byId.has(id) || !modes.has(mode)) {
    return { status: "unavailable", detail: details.unavailable };
  }
  if (mode === "balance") return { status: "unknown", reason: "windows_client_balance" };
  const names = clientProcessNames[id];
  // 只关闭本轮由工作台自己拉起的客户端（运行前 0 个进程）。
  // Never close a client that was already running, including the host assistant.
  let runningBefore = null;
  if (names && ["check", "claim"].includes(mode)) {
    try { runningBefore = (await clientProcesses(names)).count; }
    catch { runningBefore = null; }
  }
  const fallback = mode === "claim" ? "unconfirmed" : "unknown";
  try {
    const { stdout } = await execute(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-MTA",
      "-ExecutionPolicy", "Bypass", "-File", fileURLToPath(script),
      "-Client", id, "-Mode", mode], { timeout: 125_000, maxBuffer: 16_000, windowsHide: true });
    const result = JSON.parse(stdout.trim());
    if (["detect", "probe"].includes(mode) && result.status === "available") return { status: "available" };
    const status = Object.hasOwn(details, result.status) ? result.status : fallback;
    const amount = ["claimed", "already"].includes(status) &&
      Number.isSafeInteger(result.amount) && result.amount > 0 && result.amount <= 1_000_000 ? result.amount : null;
    const detail = Object.hasOwn(reasonDetails, result.reason) ? reasonDetails[result.reason] : details[status];
    return { status, amount, detail };
  } catch {
    return { status: fallback, detail: details[fallback] };
  } finally {
    if (names && runningBefore === 0) {
      try {
        const live = await clientProcesses(names);
        if (live.count > 0) await clientProcesses(names, true);
      } catch {
        // 关闭失败不影响本次领取结果。
      }
    }
  }
}