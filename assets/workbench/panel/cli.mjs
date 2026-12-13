import { resolvePort, validSession } from "./session.mjs";
const modes = new Set(["state", "connect", "resume", "confirm-session", "check", "claim", "balance", "disconnect", "desktop"]);
const [command = "state", ...args] = process.argv.slice(2);
const portArg = args.find((item) => item.startsWith("--port="));

const platformIds = args.filter((item) => !item.startsWith("--"));

async function main() {
  const port = await resolvePort(portArg?.slice(7));
  if (!modes.has(command) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("用法：node panel/cli.mjs state|connect|resume|confirm-session|check|claim|balance|disconnect|desktop [平台 ID] [--port=4373]");
  }
  if (command !== "state" && !args.includes("--approved")) throw new Error("请先确认本轮平台和操作范围，再加 --approved。");
  const origin = "http://127.0.0.1:" + port;
  const session = await fetch(origin + "/api/session", { redirect: "error", signal: AbortSignal.timeout(3000) });
  const service = session.ok && await session.json();
  if (!validSession(service)) throw new Error("端口服务或工作台版本不匹配，请使用本包的启动器。");
  const response = await fetch(origin + "/api/state", { redirect: "error", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("无法读取本地工作台。");
  const { key, ...state } = await response.json();
  if (key !== service.key || state.release !== service.release) throw new Error("工作台已切换，请重试。");
  if (command === "state") {
    console.log(JSON.stringify(state, null, 2));
    return;
  }
  const report = await fetch(origin + "/api/action", {
    method: "POST", redirect: "error",
    headers: { "Content-Type": "application/json", "X-Panel-Key": key, Origin: origin },
    body: JSON.stringify({
      mode: command, ids: platformIds, approved: true, screenshots: args.includes("--screenshots"),
      confirmSession: args.includes("--confirm-session"),
      status: args.find((item) => item.startsWith("--status="))?.slice(9),
      amount: args.some((item) => item.startsWith("--amount=")) ?
        Number(args.find((item) => item.startsWith("--amount=")).slice(9)) : undefined,
    }),
    signal: AbortSignal.timeout(875_000),
  });
  const payload = await report.json();
  if (!report.ok) throw new Error(payload.error || "操作未完成。");
  console.log(JSON.stringify(payload, null, 2));
}

main().catch((error) => {
  console.error(error.message === "fetch failed" ? "请先启动本地工作台服务（node panel/server.mjs）。" : error.message);
  process.exitCode = 1;
});
