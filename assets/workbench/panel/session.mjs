import { readFileSync } from "node:fs";
export const release = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8")).version;

export function validSession(body) {
  return body?.service === "credit-collector" && body.release === release && typeof body.key === "string" && !!body.key;
}

async function inspect(port) {
  try {
    const r = await fetch("http://127.0.0.1:" + port + "/api/session", {
      signal: AbortSignal.timeout(1200), redirect: "error",
    });
    if (!r.ok) return "occupied";
    const body = await r.json();
    if (validSession(body)) return "ready";
    return body?.service === "credit-collector" && body.release !== release ? "other" : "occupied";
  } catch (error) {
    return error.cause?.code === "ECONNREFUSED" ? "empty" : "occupied";
  }
}

// Only an implicit port may move. Never send a command to an older release.
export async function resolvePort(value) {
  if (value !== undefined) {
    const port = Number(value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("工作台端口无效。");
    return port;
  }
  const primary = await inspect(4373);
  if (primary === "ready") return 4373;
  const backup = await inspect(4374);
  if (backup === "ready" || (primary === "other" && backup === "empty")) return 4374;
  return 4373;
}
