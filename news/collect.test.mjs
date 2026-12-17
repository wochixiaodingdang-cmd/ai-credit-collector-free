import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseFeed, pickStory, publish } from "./collect.mjs";

const day = "2026-12-17";
const rows = parseFeed("buddy", '<h2 id="v1">5.13.2 版本发布 2026-12-17 灰度中</h2><li>新增编辑器功能</li><li>修复积分消耗异常问题</li>');
test("official links, dates, topic ranking and duplicate rejection", () => {
  const [story] = rows;
  assert.match(story.title,/灰度/);
  assert.match(story.summary,/积分/);
  assert.equal(pickStory(rows,day),story);
  assert.equal(pickStory(rows,day,rows),null);
  assert.equal(pickStory(rows,"2026-12-16"),null);
  assert.equal(pickStory(rows,"2026-12-24"),null);
  assert.equal(pickStory([{...story,url:"https://example.com/"}],day),null);
  assert.equal(parseFeed("openai","<item><title>ChatGPT</title><link>javascript:alert()</link><pubDate>2026-12-17</pubDate></item>").length,0);
});
test("one edition per day, retain the last good edition on failure", async t => {
  const dir = await mkdtemp(join(tmpdir(),"news-"));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const file = join(dir,"daily.json");
  await publish(file,day,async()=>rows);
  const saved = await readFile(file,"utf8");
  assert.equal(JSON.parse(saved).history[0].selected,day);
  await publish(file,day,async()=>assert.fail());
  await assert.rejects(publish(file,"2026-12-18",async()=>[]));
  await publish(file,"2026-12-18",async()=>rows);
  assert.equal(await readFile(file,"utf8"),saved);
});
