import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collect, createNews } from "../panel/news.mjs";
import { createPanel } from "../panel/server.mjs";

const edition = JSON.parse(await readFile(new URL("../panel/news-seed.json",import.meta.url),"utf8"));
const [item] = edition.history;
const date = new Date(item.selected + "T15:59:00Z");
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(),"credit-news-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
test("news: only official dated links survive, CDN and GitHub API fallback works",async () => {
  let calls = 0;
  const items = await collect(async (url,options) => {
    assert.equal(options.credentials,"omit");
    if (++calls === 1) throw Error();
    if (calls === 2) {
      assert.equal(new URL(url).hostname,"cdn.jsdelivr.net");
      return Response.json({version:1,history:[]});
    }
    assert.equal(new URL(url).hostname,"api.github.com");
    return Response.json({...edition, history:[{...item,url:"javascript:1"},{...item,published:"2030-12-31"}, {...item,private:"ignored"}]});
  },item.selected);
  assert.equal(calls,3);
  assert.deepEqual(items,[item]);
  assert.deepEqual(await collect(async()=>new Response("x".repeat(65537)),item.selected),[]);
});
test("news: cache, concurrency, Beijing rollover, retries, disable persists", async t => {
  const dataDir = await temp(t);
  let calls=0, time=date.getTime();
  const opts = {dataDir,clock:()=>new Date(time),seed:null,gather:async()=>++calls===1?[item]:[]};
  const svc = createNews(opts);
  assert.equal((await svc.status()).item,null);
  await Promise.all([svc.refresh(),svc.refresh()]);
  assert.equal((await svc.refresh()).fresh,true);
  assert.equal(calls,1);
  time+=61000;
  const previous = await svc.refresh();
  assert.equal(previous.fresh,false);
  assert.deepEqual(previous.item,item);
  assert.equal(previous.issue,"offline");
  await svc.refresh();
  assert.equal(calls,2);
  time+=3600001;
  assert.equal((await svc.status()).due,true);
  await svc.configure(false);
  const svc2 = createNews(opts);
  assert.equal((await svc2.refresh()).enabled,false);
  assert.equal(calls,2);
  await svc2.configure(true);
  assert.equal((await svc2.refresh()).item.selected,item.selected);
});
test("news: offline first launch keeps dated seed and never marks it current", async t=>{
  const svc = createNews({dataDir:await temp(t),clock:()=>new Date(+date+10*86400000),gather:async()=>[]});
  const news = await svc.refresh();
  assert.equal(news.issue,"offline");
  assert.equal(news.fresh,false);
  assert.deepEqual(news.item,item);
});
test("news: isolated switch and same-origin protection", async t => {
  const dataDir = await temp(t);
  const server = createPanel({dataDir,clock:()=>date,runner:()=>assert.fail(),desktopRunner:()=>assert.fail()});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  t.after(()=>{server.closeAllConnections();server.close()});
  const origin = "http://127.0.0.1:"+server.address().port;
  const {key}=await (await fetch(origin+"/api/session")).json();
  const post = token=>fetch(origin+"/api/news",{method:"POST",headers:{"Content-Type":"application/json",origin,"X-Panel-Key":token},body:'{"enabled":false}'});
  assert.equal((await post("wrong")).status,403);
  assert.equal((await (await post(key)).json()).enabled,false);
  assert.equal((await (await fetch(origin+"/api/news")).json()).enabled,false);
  assert.equal((await fetch(origin+"/api/state")).status,200);
});
