// Only public, fixed, HTTPS feeds. No account, webview or provider cookies.
import { beijingDay } from "./platforms.mjs";

export const feeds = {
  buddy: ["WorkBuddy", "https://www.codebuddy.cn/docs/workbuddy/Changelog"],
  bailian: ["阿里云百炼", "https://help.aliyun.com/zh/model-studio/product-announcements"],
  cloud: ["腾讯云 CloudBase", "https://docs.cloudbase.net/changelog"],
  openai: ["OpenAI", "https://openai.com/news/rss.xml"],
  google: ["Google", "https://blog.google/innovation-and-ai/technology/ai/rss/"],
  github: ["GitHub", "https://blog.github.com/changelog/feed/"],
};
const allowed = {
  buddy: /^https:\/\/www\.codebuddy\.cn\/docs\/workbuddy\/Changelog(?:#[^\s]*)?$/,
  bailian: /^https:\/\/www\.aliyun\.com\/notice\/\d+\/?$/,
  cloud: /^https:\/\/docs\.cloudbase\.net\/changelog\/updates\/[\w-]+\/?$/,
  openai: /^https:\/\/openai\.com\/index\/[\w-]+\/?$/,
  google: /^https:\/\/blog\.google\/(?:innovation-and-ai|technology|products)\/[\w/-]+$/,
  github: /^https:\/\/(?:github\.blog|blog\.github\.com)\/changelog\/[\w-]+\/?$/,
};
function validDay(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s + "T");
}
export function validItem(item) {
  if (!item || typeof item.key !== "string" || !Object.hasOwn(feeds, item.key) || !validDay(item.published) ||
      !["title","summary","impact","url","category"].every(k => typeof item[k] === "string" && item[k].length > 0 && item[k].length <= 480)) return false;
  try {
    const url = new URL(item.url);
    return item.source === feeds[item.key][0] && url.href === item.url && allowed[item.key].test(url.href);
  } catch { return false; }
}

export async function download(url, request = fetch) {
  const response = await request(url, {
    signal: AbortSignal.timeout(4500), redirect: "error", credentials: "omit",
    headers: { "User-Agent": "AI-Credit-Collector", Accept: "application/vnd.github.raw+json" },
  });
  if (!response.ok || !response.body) throw new Error("source unavailable");
  const max = 65536;
  const buffers = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > max) throw new Error("source too large");
    buffers.push(part);
  }
  return Buffer.concat(buffers).toString("utf8");
}


const repo = "wochixiaodingdang-cmd/ai-credit-collector-free";
const endpoints = [
  "https://raw.githubusercontent.com/" + repo + "/main/news/daily.json",
  "https://cdn.jsdelivr.net/gh/" + repo + "@main/news/daily.json",
  "https://api.github.com/repos/" + repo + "/contents/news/daily.json?ref=main",
];
function safeRows(history, day) {
  if (!Array.isArray(history)) return [];
  return history.slice(0,7).filter(row => validItem(row) && validDay(row.selected) &&
    row.published <= row.selected && row.selected <= day &&
    Date.parse(row.selected) - Date.parse(row.published) < 7 * 86400000)
    .map(({key,source,published,title,summary,impact,url,category,selected}) =>
      ({key,source,published,title,summary,impact,url,category,selected}))
    .sort((a,b) => b.selected.localeCompare(a.selected));
}
export async function collect(request = fetch, day = beijingDay(new Date())) {
  let best = [];
  for (const url of endpoints) {
    try {
      const json = JSON.parse(await download(url,request));
      const rows = json.version === 1 && safeRows(json.history,day);
      if (!rows?.length) continue;
      if (rows[0].selected === day) return rows;
      if (!best.length || rows[0].selected > best[0].selected) best = rows;
      // The original file takes priority over cached copies.
      if (url === endpoints[0]) return best;
    } catch { /* try the next public endpoint */ }
  }
  return best;
}
import { mkdir, readFile, rename, writeFile, unlink, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isMain, workbenchDataDir } from "./entrypoint.mjs";

async function load(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT" || error instanceof SyntaxError) return fallback;
    throw error;
  }
}
async function save(file, value) {
  const temp = file + "." + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(value) + "\n", { flag: "wx", mode: 0o600 });
    await rename(temp, file);
  } finally { await unlink(temp).catch(() => {}); }
}

export function createNews({dataDir, clock = () => new Date(), gather = day => collect(fetch,day), seed = new URL("./news-seed.json", import.meta.url)} = {}) {
  const file = join(dataDir, "daily-news.json");
  const disabled = join(dataDir, "news-disabled");
  const lock = file + ".lock";
  let flight;
  async function enabled() {
    try { await stat(disabled); return false; }
    catch (e) { if (e.code === "ENOENT") return true; throw e; }
  }
  async function configure(on) {
    if (typeof on !== "boolean") throw new Error("新闻开关无效。");
    await mkdir(dataDir, {recursive:true, mode:0o700});
    if (!on) await save(disabled, true);
    else await unlink(disabled).catch(e => { if (e.code !== "ENOENT") throw e; });
  }
  async function state() {
    const day = beijingDay(clock());
    if (!await enabled()) return { enabled: false, day, item: null };
    const data = await load(file, {});
    let history = safeRows(data?.history,day);
    if (!history.length && seed) history = safeRows((await load(seed,{})).history,day);
    const item = history[0] || null;
    const fresh = item?.selected === day && data?.day === day && !data.issue;
    const elapsed = clock().getTime() - data?.checkedAt;
    const cooldown = data?.day === day && elapsed >= 0 && elapsed < 3600000;
    return { history, info: { enabled: true, day, item, fresh, due: !fresh && !cooldown,
      issue: fresh ? null : data?.issue || "empty" } };
  }
  async function status() {
    const saved = await state();
    return saved.info ?? saved;
  }
  async function update() {
    if (!(await status()).due) return status();
    await mkdir(dataDir, {recursive:true, mode:0o700});
    try { await writeFile(lock, String(process.pid), { flag:"wx", mode:0o600 }); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      const old = await stat(lock).catch(() => null);
      if (old && Date.now() - old.mtimeMs > 120000) await unlink(lock).catch(() => {});
      return { ...await status(), retry: true };
    }
    try {
      const saved = await state();
      if (!saved.info?.due) return saved.info ?? saved;
      const stories = await gather(saved.info.day).catch(() => []);
      const day = beijingDay(clock());
      const incoming = safeRows(stories,day);
      const history = incoming.length && (!saved.history.length || incoming[0].selected >= saved.history[0].selected)
        ? incoming : saved.history;
      if (!await enabled()) return status();
      await save(file, {day, checkedAt: clock().getTime(), history: history.slice(0,7),
        issue: !incoming.length ? "offline" : incoming[0].selected === day ? null : "empty"});
      return status();
    } finally { await unlink(lock).catch(() => {}); }
  }
  function refresh() {
    if (!flight) flight = update().finally(() => { flight = null; });
    return flight;
  }
  return { status, refresh, configure };
}

if (isMain(import.meta.url)) {
  const service = createNews({dataDir:workbenchDataDir()});
  service.refresh().then(result => {
    console.log(JSON.stringify(result));
    if (result.issue === "offline" && !result.item) process.exitCode = 2;
  }).catch(() => { console.error("新闻缓存更新失败，请检查本机数据目录。"); process.exitCode = 1; });
}
