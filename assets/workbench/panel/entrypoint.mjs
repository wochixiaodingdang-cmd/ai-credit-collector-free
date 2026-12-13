import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
export function workbenchDataDir() {
  if (process.env.CREDIT_DATA_DIR) return resolve(process.env.CREDIT_DATA_DIR);
  if (existsSync(join(root, "vendor", "node", "manifest.json"))) {
    if (process.platform === "win32" && process.env.LOCALAPPDATA) {
      return join(process.env.LOCALAPPDATA, "AI Credit Collector");
    }
    if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "AI Credit Collector");
  }
  return join(root, "local-data");
}

export function isMain(url) {
  if (!process.argv[1]) return false;
  try { return pathToFileURL(realpathSync(process.argv[1])).href === url; }
  catch { return false; }
}
