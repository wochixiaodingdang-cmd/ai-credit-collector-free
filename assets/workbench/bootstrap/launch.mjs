import { spawn } from "node:child_process";

import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { resolvePort, validSession } from "../panel/session.mjs";
const port = await resolvePort(process.argv[2] || undefined);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid workbench port.");
const origin = "http://127.0.0.1:" + port;
const root = new URL("../", import.meta.url);


async function existingPanel() {
  try {
    const response = await fetch(origin + "/api/session", { redirect: "error", signal: AbortSignal.timeout(800) });
    if (!response.ok) return "occupied";
    const body = await response.json();
    return validSession(body) ? "ready" : "occupied";
  } catch (error) {
    if (error.cause?.code === "ECONNREFUSED") return "empty";
    return "occupied";
  }
}

let state = await existingPanel();
if (state === "empty") {
  const server = spawn(process.execPath, [fileURLToPath(new URL("panel/server.mjs", root)), "--port", String(port)], {
    cwd: fileURLToPath(root), env: process.env, detached: true, stdio: "ignore", windowsHide: true,
  });
  let launchError;
  server.once("error", (error) => { launchError = error; });
  server.unref();
  for (let elapsed = 0; state === "empty" && elapsed < 16; elapsed++) {
    await delay(300);
    if (launchError) throw launchError;
    state = await existingPanel();
  }
}
if (state !== "ready") {
  const message = state === "occupied" ? "This port is occupied by another service or workbench version. Choose another port." :
    "The local workbench did not start.";
  console.error(message);
  process.exitCode = 1;
} else {
  console.log(origin + "/");
}
