// Only public, fixed, HTTPS feeds. No account, webview or provider cookies.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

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
const entities = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
function plain(value) {
  return (value || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " ")
    .replace(/&(amp|quot|apos|lt|gt|nbsp|#x[\da-fA-F]+|#\d+);/g, (_, s) => {
      const n = Number(s.slice(1).replace(/^x/, "0x"));
      return entities[s] ?? (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ");
    }).replace(/<[^>]*>/g, " ").replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ").trim();
}
function clip(s, n) { return s.length > n ? s.slice(0, n - 1) + "…" : s; }
function validDay(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s + "T");
}
export function validItem(item) {
  if (!item || typeof item.key !== 'string' || !Object.hasOwn(feeds, item.key) || !validDay(item.published) ||
      !["title","summary","impact","url","category"].every(k => typeof item[k] === "string" && item[k].length > 0 && item[k].length <= 480)) return false;
  try {
    const url = new URL(item.url);
    return item.source === feeds[item.key][0] && url.href === item.url && allowed[item.key].test(url.href);
  } catch { return false; }
}

const topics = [
  [/积分|免费|计费|降价|用量|涨价|额度|费用|价格|调价|付费|闲时|限免|收费|商业化|credits? |free tier|usage limit|pricing|quota/i, "额度与费用", "如果你在用这项服务，先对照官方说明核对版本、适用范围和用量记录，再安排高消耗任务。"],
  [/下线|停服|弃用|停用|迁移|停止支持|deprecat|retir|sunset/i, "服务变动", "检查常用工作流是否依赖相关模型或接口，留意公告中的生效日期和替代方案。"],
  [/新模型|新增|模型|发布|上线|更新|升级|launch|introduc|available|releas|new |model/i, "产品更新", "新功能可能分批开放，先核对适用的版本、地区及套餐。"],
];
function topic(text) { return topics.find(([re]) => re.test(text)); }
function adapt(text) {
  if (/积分/.test(text) && /异常|重复累计/.test(text) && /修复/.test(text)) {
    return "若遇到积分消耗异常，可先确认客户端版本，再对照官方用量明细。修复说明不代表历史扣费会自动退回。";
  }
  if (/免费.*商业化|转付费/.test(text)) return "如果正在试用，先查看免费期结束时间和后续计费方式，尤其留意仍在运行的自动任务。";
  if (/闲时/.test(text)) return "有定时调用的用户可核对新的闲时时段、适用模型和计费方式。";
  return topic(text)?.[2] || "请到官方原文确认变更对当前版本和使用方式的影响。";
}

export function parseFeed(key, raw) {
  const [source, base] = feeds[key];
  const items = [];
  function add(published, title, summary, href, impact) {
    if (!href || !title || !summary || !validDay(published)) return;
    let url;
    try { url = new URL(href, base).href; } catch { return; }
    const body = title + " " + summary;
    const item = { key, source, published, title: clip(title, 100), summary: clip(summary, 155),
      category: topic(body)?.[1] || "工具动态", impact: impact || adapt(body), url };
    if (validItem(item)) items.push(item);
  }
  const html = raw.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  if (key === "buddy") {
    for (const block of html.split(/<h2\b/i).slice(1, 30)) {
      const [head, body] = block.split("</h2>");
      if (!body) continue;
      const date = head.match(/20\d\d-\d\d-\d\d/)?.[0];
      const version = head.match(/\d+\.\d+\.\d+/)?.[0];
      if (!version) continue;
      const entries = [...body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map(m => plain(m[1])).filter(s => s.length >= 6);
      entries.sort((a,b) => Number(topics[0][0].test(b)) - Number(topics[0][0].test(a)));
      if (!entries.length) continue;
      const id = head.match(/id="([^"]+)"/)?.[1];
      const lead = entries[0];
      const creditFix = /修复/.test(lead) && /积分/.test(lead) && /异常|重复累计/.test(lead);
      const title = "WorkBuddy " + version + (creditFix ? " 修复积分异常消耗问题" : " 版本更新") + (/灰度中/.test(head) ? "（灰度中）" : "");
      add(date, title, lead, id ? "#" + id : base);
    }
  } else if (key === "bailian") {
    for (const block of html.split(/<h3\b/i).slice(1, 60)) {
      const date = block.match(/^[^>]*>\s*(20\d\d-\d\d-\d\d)\s*<\/h3>/)?.[1];
      for (const match of block.matchAll(/<a\b[^>]*href="(https:\/\/www\.aliyun\.com\/notice\/\d+\/?)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const title = plain(match[2]).replace(/^【大模型服务平台百炼】/, "");
        const tag = plain(block.match(/<span class="rkb-update-tag">([^<]+)<\/span>/)?.[1]);
        add(date, title, adapt(title), match[1], "这是百炼发布的" + (tag && tag !== "其他" ? tag : "产品") + "公告。公告发布日期和实际生效时间可能不同，请按原文核对。");
      }
    }
  } else if (key === "cloud") {
    for (const part of html.split(/<article\b/i).slice(1, 50)) {
      const block = part.split("</article>")[0];
      const date = block.match(/datetime="(20\d\d-\d\d-\d\d)/)?.[1];
      const link = block.match(/<h2[^>]*>\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
      const title = plain(link?.[2]);
      if (/(?:\bAI\b|模型|智能体|Agent|Token)/i.test(title)) add(date, title, plain(block.match(/<p[^>]*>([\s\S]*?)<\/p>/)?.[1]), link?.[1]);
    }
  } else {
    for (const item of html.split(/<item\b[^>]*>/i).slice(1, 60)) {
      const field = name => plain(item.match(new RegExp("<"+name+">(.*?)</"+name+">","is"))?.[1]);
      const date = new Date(field("pubDate"));
      const title = field("title"), url = field("link");
      if (!Number.isFinite(date.getTime()) || !/ChatGPT|Codex|OpenAI API|GPT-|Gemini|NotebookLM|Google Flow|Copilot|Veo |Imagen |AI Studio|Antigravity/i.test(title)) continue;
      const published = (key === "github" && url.match(/changelog\/(\d{4}-\d\d-\d\d)-/)?.[1]) || date.toISOString().slice(0,10);
      const description = field("description").split(/(?<=[.!?])\s+/)[0];
      add(published, title, description || adapt(title), url);
    }
  }
  return items;
}


export function pickStory(stories, day, history = []) {
  const score = item => {
    const age = (Date.parse(day) - Date.parse(item.published)) / 86400000;
    const subject = item.title + " " + item.summary;
    return (/[\u4e00-\u9fff]/.test(item.title) ? 23 : 0) +
      (topics[0][0].test(subject) ? 26 : topics[1][0].test(subject) ? 16 : 0) +
      (item.key === "buddy" ? 6 : 0) - age * 11;
  };
  const norm = text => text.toLowerCase().replace(/[\p{P}\s]/gu, "");
  const candidates = stories.filter(item => validItem(item) && item.published <= day &&
    Date.parse(day) - Date.parse(item.published) < 7 * 86400000 &&
    !history.some(old => item.url === old.url || norm(item.title) === norm(old.title)));
  return candidates.sort((a, b) => score(b) - score(a) || b.published.localeCompare(a.published) || a.url.localeCompare(b.url))[0] || null;
}

export async function download(url, request = fetch) {
  const response = await request(url, {
    signal: AbortSignal.timeout(7500), redirect: "error", credentials: "omit",
    headers: { Accept: "application/rss+xml, application/xml, text/html, application/json" },
  });
  if (!response.ok || !response.body) throw new Error("source unavailable");
  const max = 2400000;
  const buffers = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > max) throw new Error("source too large");
    buffers.push(part);
  }
  return Buffer.concat(buffers).toString("utf8");
}

export async function collect(request = fetch) {
  const groups = await Promise.allSettled(Object.entries(feeds).map(async ([key, [, url]]) =>
    parseFeed(key, await download(url, request))));
  groups.forEach((group, i) => console.log(Object.keys(feeds)[i], group.status === "fulfilled" ? group.value.length : "unavailable"));
  return groups.flatMap(group => group.status === "fulfilled" ? group.value : []);
}

export async function publish(file, day, gather = collect) {
  let previous = { version: 1, history: [] };
  try { previous = JSON.parse(await readFile(file, "utf8")); }
  catch (e) { if (e.code !== "ENOENT") throw e; }
  if (previous.version !== 1 || !Array.isArray(previous.history) ||
      previous.history.some(row => !validItem(row) || !validDay(row.selected) || row.selected > day || row.published > row.selected)) {
    throw new Error("Unexpected news history");
  }
  if (previous.history.some(row => row.selected === day)) return "already published";
  const stories = await gather();
  if (!stories.length) throw new Error("No readable sources. Keeping previous edition.");
  const pick = pickStory(stories, day, previous.history);
  if (!pick) return "no new story";
  const history = [{ ...pick, selected: day }, ...previous.history].slice(0, 7);
  await writeFile(file, JSON.stringify({ version: 1, history }, null, 2) + "\n");
  return "published " + pick.key;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
  const result = await publish(new URL("./daily.json", import.meta.url), day);
  console.log(day, result);
  // Manual health check can exercise the official sites even after publication.
  if (result === "already published" && process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    const preview = pickStory(await collect(), day);
    if (!preview) throw new Error("No recent eligible stories");
    console.log("Preview only:", preview.key, preview.published);
  }
}
