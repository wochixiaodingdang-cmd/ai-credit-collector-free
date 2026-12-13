import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createPanel, egoCommand } from "../panel/server.mjs";
import { supportedOnHost } from "../panel/platforms.mjs";

async function setup(t, scenario, saved, desktopRunner) {
  const dataDir = await mkdtemp(join(tmpdir(), "ai-credit-test-"));
  if (saved) await writeFile(join(dataDir, "records.json"), JSON.stringify(saved));
  let now = new Date("2026-12-03T15:40:00Z");
  const calls = [];
  const runner = async (input) => {
    calls.push(input);
    return scenario(input, calls.length);
  };
  const server = createPanel({ dataDir, clock: () => now, runner, desktopRunner });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });
  const getState = async () => (await fetch(origin + "/api/state")).json();
  const { key } = await getState();
  const request = (mode, ids = ["wps"], overrides = {}) => fetch(origin + "/api/action", {
    method: "POST",
    headers: { Origin: origin, "X-Panel-Key": key, "Content-Type": "application/json", ...overrides.headers },
    body: JSON.stringify({ mode, ids, approved: true, ...overrides.body }),
  });
  const act = async (...args) => {
    const response = await request(...args);
    const payload = await response.json();
    assert.equal(response.status, 200, payload.error);
    return payload;
  };
  return { calls, getState, request, act, origin, setTime: (value) => { now = new Date(value); } };
}

function checked(input, status = "claimed", amount = 100) {
  return { results: input.platforms.map((platform) => ({
    id: platform.id, status, detail: "测试回执", amount,
  })) };
}

test("Windows can launch an Ego executable or shim without placing the browser script on the command line", () => {
  const executable = "C:\\Program Files (x86)\\Ego Lite\\ego-browser.cmd";
  const windows = egoCommand(executable, "win32");
  assert.deepEqual(windows.args, ["/d", "/v:off", "/s", "/c", '""' + executable + '" nodejs"']);
  assert.equal(windows.options.windowsVerbatimArguments, true);
  assert.throws(() => egoCommand("C:\\%UNTRUSTED%\\ego-browser.cmd", "win32"));
  assert.deepEqual(egoCommand("ego-browser", "darwin").args, ["nodejs"]);
  assert.equal(supportedOnHost({}, "win32"), true);
  assert.equal(supportedOnHost({ native: true }, "win32"), false);
  assert.equal(supportedOnHost({ id: "workbuddy", native: true }, "win32"), true);
  assert.equal(supportedOnHost({ id: "lobsterai", native: true }, "win32"), true);
  assert.equal(supportedOnHost({ id: "workbuddy", native: true }, "linux"), false);
  assert.equal(supportedOnHost({ native: true }, "darwin"), true);
});

test("homepage and static assets work; unauthorized mutations never start Ego", async (t) => {
  const panel = await setup(t, () => assert.fail("Ego should not run"));
  for (const asset of ["/", "/app.js", "/styles.css"]) assert.equal((await fetch(panel.origin + asset)).status, 200);
  assert.equal((await panel.request("claim", undefined, { headers: { Origin: "https://other.example" } })).status, 403);
  assert.equal((await panel.request("claim", undefined, { body: { approved: false } })).status, 400);
  assert.equal((await panel.request("claim", ["not-a-platform"])).status, 400);
  assert.equal(panel.calls.length, 0);
});

test("an open dashboard is notified after a CLI action saves the result", async (t) => {
  const panel = await setup(t, (input) => checked(input, "claimed", 100));
  const updates = await fetch(panel.origin + "/api/updates", { signal: AbortSignal.timeout(3000) });
  assert.match(updates.headers.get("content-type"), /^text\/event-stream/);
  const reader = updates.body.getReader();
  const decoder = new TextDecoder();
  try {
    let received = decoder.decode((await reader.read()).value);
    assert.match(received, /: connected/);
    await panel.act("claim", ["wps"]);
    while (!received.includes("data: action\n\n")) {
      const event = await reader.read();
      assert.equal(event.done, false);
      received += decoder.decode(event.value);
    }
    assert.equal((await panel.getState()).records[0].amount, 100);
  } finally {
    await reader.cancel();
  }
});

test("a balance refresh is independently authorized and preserves the original claim record", async (t) => {
  const panel = await setup(t, (input) => {
    if (input.mode === "claim") return checked(input, "claimed", 100);
    assert.equal(input.mode, "balance");
    assert.equal(input.screenshots, undefined);
    return { results: [{ id: "wps", status: "balance", amount: 0, expires: [
      { day: "2026-12-03", time: "22:00", scope: "dailyGrant" },
      { day: "2026-12-04", time: "24:00", scope: "dailyGrant" },
      { day: "2026-12-04", time: "24:00", scope: "dailyGrant" },
      { day: "2026-12-05", time: "24:30", scope: "upcoming" },
    ] }, { id: "coze", status: "unknown", reason: "entry_not_found" }] };
  }, undefined, async ({ mode, id }) => {
    assert.deepEqual({ mode, id }, { mode: "balance", id: "workbuddy" });
    return { status: "balance", amount: 250 };
  });
  assert.equal((await panel.request("balance", ["wps"], { body: { approved: false } })).status, 400);
  await panel.act("claim", ["wps"]);
  const result = await panel.act("balance", ["wps", "workbuddy", "coze"], { body: { screenshots: true } });
  assert.deepEqual(result.balances[0].expires, [{ day: "2026-12-04", time: "24:00", scope: "dailyGrant" }]);
  const state = await panel.getState();
  assert.equal(state.records[0].amount, 100);
  assert.equal(state.balances.wps.amount, 0);
  assert.equal(state.balances.workbuddy.amount, 250);
  assert.match(state.balances.coze.detail, /未定位到官方余额入口/);
  await panel.act("disconnect", ["wps"]);
  assert.equal((await panel.getState()).balances.wps, undefined);
});

test("connecting opens a handoff; resuming can only inspect the selected accounts", async (t) => {
  const panel = await setup(t, (input) => input.mode === "connect" ? { awaitingLogin: true } : checked(input, "ready", null));
  assert.deepEqual((await panel.act("connect", ["wps", "mingjing"])).pending, ["wps", "mingjing"]);
  assert.equal((await panel.act("claim", ["wps"])).pending.length, 2);
  assert.equal(panel.calls.length, 1);
  const report = await panel.act("resume", ["monkeycode"]);
  assert.deepEqual(report.results.map((result) => result.id), ["wps", "mingjing"]);
  assert.equal(panel.calls[1].mode, "check");
  assert.equal(panel.calls[1].resume, true);
  const state = await panel.getState();
  assert.equal(state.pending.length, 0);
  assert.equal(state.accounts.wps.status, "connected");
});

test("repeat claims use confirmed records until the Beijing day or account binding changes", async (t) => {
  const panel = await setup(t, (input) => checked(input));
  assert.equal((await panel.act("claim")).results[0].status, "claimed");
  const repeat = await panel.act("claim");
  assert.equal(repeat.results[0].status, "already");
  assert.equal(repeat.results[0].amount, 100);
  assert.equal(panel.calls.length, 1);
  await panel.act("disconnect");
  assert.equal((await panel.act("claim")).results[0].status, "claimed");
  panel.setTime("2026-12-03T16:00:01Z");
  assert.equal((await panel.act("claim")).results[0].day, "2026-12-04");
  assert.equal(panel.calls.length, 3);
});

test("an uncertain or interrupted claim is checked and never immediately submitted again", async (t) => {
  const panel = await setup(t, (input, count) => count === 1 ? { error: "连接中断" } : checked(input, "ready", null));
  assert.equal((await panel.request("claim")).status, 400);
  assert.equal((await panel.act("claim")).results[0].status, "unconfirmed");
  assert.deepEqual(panel.calls.map((call) => call.mode), ["claim", "check"]);
});

test("screenshots are off by default and a permitted receipt has one generated basename", async (t) => {
  const panel = await setup(t, (input) => ({
    results: input.platforms.map(({ id }) => ({ id, status: "automatic", amount: 300, detail: "测试回执", evidence: true })),
  }));
  assert.equal((await panel.act("claim", ["raccoon"])).results[0].proof, undefined);
  assert.equal(panel.calls[0].screenshots, null);
  const withProof = await panel.act("check", ["raccoon"], { body: { screenshots: true } });
  assert.match(withProof.results[0].proof, /^2026-12-03_raccoon_[0-9a-f]{10}\.png$/);
});

test("the larger catalog is processed in batches and returned in selection order", async (t) => {
  const panel = await setup(t, (input) => checked(input, "ready", null));
  const all = (await panel.getState()).platforms.filter((platform) => !platform.desktop).map((platform) => platform.id);
  assert.equal(all.length, 10);
  assert.equal((await panel.request("connect", all)).status, 400);
  const result = await panel.act("check", all);
  assert.deepEqual(panel.calls.map((input) => input.platforms.length), [5, 5]);
  assert.deepEqual(result.results.map((row) => row.id), all);
});

test("desktop receipts use their own explicit action and keep the first verified result", async (t) => {
  const panel = await setup(t, () => assert.fail("desktop receipt must not invoke Ego"));
  const first = await panel.act("desktop", ["workbuddy"], { body: { status: "claimed", amount: 100 } });
  assert.equal(first.results[0].amount, 100);
  const again = await panel.act("desktop", ["workbuddy"], { body: { status: "unknown", amount: 25 } });
  assert.equal(again.results[0].status, "claimed");
  assert.equal((await panel.request("desktop", ["wps"], { body: { status: "claimed" } })).status, 400);
});

test("WorkBuddy can claim by itself and skips a duplicate after a verified receipt", async (t) => {
  const modes = [];
  const panel = await setup(t, () => assert.fail("WorkBuddy must not invoke Ego"), undefined, async (input) => {
    modes.push(input.mode);
    assert.deepEqual(Object.keys(input).sort(), ["dataDir", "id", "mode"]);
    assert.equal(input.id, "workbuddy");
    return { status: "claimed", amount: 100, detail: "模拟客户端回执" };
  });
  assert.equal((await panel.request("claim", ["workbuddy"], { body: { approved: false } })).status, 400);
  assert.deepEqual(modes, []);
  const first = (await panel.act("claim", ["workbuddy"], { body: { screenshots: true } })).results[0];
  assert.equal(first.status, "claimed");
  assert.equal(first.amount, 100);
  assert.equal(first.proof, undefined);
  const repeat = (await panel.act("claim", ["workbuddy"])).results[0];
  assert.equal(repeat.status, "already");
  assert.equal(repeat.amount, 100);
  assert.deepEqual(modes, ["claim"]);
  assert.deepEqual((await panel.getState()).records, [first]);
  panel.setTime("2026-12-03T16:00:01Z");
  assert.equal((await panel.act("claim", ["workbuddy"])).results[0].day, "2026-12-04");
  assert.deepEqual(modes, ["claim", "claim"]);
});

test("a WorkBuddy permission request leaves web results available and can be retried", async (t) => {
  let runs = 0;
  const panel = await setup(t, (input) => checked(input), undefined, async () => {
    runs++;
    return runs === 1 ? { status: "permission", detail: "需授权", amount: 100 } :
      { status: "claimed", detail: "确认到账", amount: 100 };
  });
  const first = (await panel.act("claim", ["wps", "workbuddy"])).results;
  assert.deepEqual(first.map(({ id, status }) => [id, status]), [["wps", "claimed"], ["workbuddy", "permission"]]);
  assert.equal(first[1].amount, null);
  assert.deepEqual(panel.calls[0].platforms.map(({ id }) => id), ["wps"]);
  assert.equal((await panel.act("claim", ["workbuddy"])).results[0].status, "claimed");
  assert.equal(runs, 2);
});

test("a pending Ego handoff leaves the WorkBuddy-only button usable", async (t) => {
  const modes = [];
  const panel = await setup(t, (input) => input.mode === "connect" ?
    { awaitingLogin: true } : checked(input, "ready", null), undefined, async ({ mode }) => {
    modes.push(mode);
    return { status: "claimed", amount: 100, detail: "模拟客户端回执" };
  });
  assert.deepEqual((await panel.act("connect", ["wps"])).pending, ["wps"]);
  assert.equal((await panel.act("claim", ["workbuddy", "wps"])).results.length, 0);
  assert.deepEqual(modes, []);
  const report = await panel.act("claim", ["workbuddy"]);
  assert.equal(report.results[0].status, "claimed");
  assert.deepEqual(report.pending, ["wps"]);
  assert.deepEqual(modes, ["claim"]);
  assert.equal(panel.calls.length, 1);
  assert.deepEqual((await panel.act("resume", ["workbuddy"])).pending, []);
  assert.deepEqual(modes, ["claim"]);
});

test("a check and an uncertain retry cannot submit another WorkBuddy claim", async (t) => {
  const modes = [];
  const panel = await setup(t, () => assert.fail("WorkBuddy must not invoke Ego"), undefined, async ({ mode }) => {
    modes.push(mode);
    if (mode === "claim") throw new Error("模拟客户端中断");
    return modes.length === 4 ? { status: "already", amount: 100 } : { status: "ready" };
  });
  assert.equal((await panel.act("check", ["workbuddy"])).results[0].status, "ready");
  assert.equal((await panel.act("claim", ["workbuddy"])).results[0].status, "unconfirmed");
  assert.equal((await panel.act("claim", ["workbuddy"])).results[0].status, "unconfirmed");
  assert.equal((await panel.act("claim", ["workbuddy"])).results[0].status, "already");
  assert.deepEqual(modes, ["check", "claim", "check", "check"]);
  assert.deepEqual((await panel.getState()).attempts, {});
});

test("removed clients cannot claim while the remaining native clients still run", async (t) => {
  const requests = [];
  const panel = await setup(t, () => assert.fail("desktop must not invoke Ego"), undefined, async ({ id, mode }) => {
    requests.push([id, mode]);
    return mode === "claim" ? { status: "claimed", amount: 100 } : { status: "automatic", amount: 800 };
  });
  assert.equal((await panel.request("claim", ["qoder"])).status, 400);
  assert.equal((await panel.request("claim", ["skywork"])).status, 400);
  assert.equal((await panel.act("claim", ["lobsterai"])).results[0].status, "claimed");
  assert.deepEqual(requests, [["lobsterai", "claim"]]);
});

test("a web error does not discard a completed WorkBuddy receipt", async (t) => {
  const panel = await setup(t, () => ({ error: "模拟 Ego 中断" }), undefined,
    async () => ({ status: "claimed", amount: 100 }));
  const report = await panel.act("claim", ["wps", "workbuddy"]);
  assert.match(report.message, /Ego/);
  assert.deepEqual(report.results.map(({ id, status }) => [id, status]), [["workbuddy", "claimed"]]);
  assert.equal((await panel.getState()).records[0].status, "claimed");
});

test("removed providers are omitted from the active panel and never visited", async (t) => {
  const removed = ["pai", "qoder", "codearts", "universe", "meoo", "modelscope", "doubao", "trae", "minimax", "skywork"];
  const panel = await setup(t, (input) => checked(input, "unknown", null),
    { accounts: { modelscope: { status: "connected" } }, records: [{ id: "pai", day: "2026-12-07" }],
      attempts: { modelscope: { day: "2026-12-07" } }, pending: ["pai"] });
  panel.setTime("2026-12-07T05:00:00Z");
  const state = await panel.getState();
  assert.equal(state.platforms.length, 12);
  assert.ok(state.platforms.every(({ id }) => !removed.includes(id)));
  assert.deepEqual(state.accounts, {});
  assert.deepEqual(state.attempts, {});
  assert.deepEqual(state.records, []);
  assert.deepEqual(state.pending, []);
  const report = await panel.act("check", [...removed, "wps"]);
  assert.deepEqual(report.results.map(({ id, status }) => [id, status]), [["wps", "unknown"]]);
  assert.deepEqual(panel.calls[0].platforms.map(({ id }) => id), ["wps"]);
  assert.equal((await panel.request("connect", ["pai"])).status, 400);
  assert.equal(panel.calls.length, 1);
});

test("Coze uses the official new entry starting on the announced Beijing day", async (t) => {
  const panel = await setup(t, (input) => checked(input, "unknown", null));
  panel.setTime("2026-12-10T15:59:00Z");
  await panel.act("check", ["coze"]);
  panel.setTime("2026-12-10T16:00:00Z");
  await panel.act("check", ["coze"]);
  assert.deepEqual(panel.calls.map(({ platforms }) => platforms[0].url), [
    "https://www.coze.cn/", "https://lite.trae.cn/",
  ]);
});

test("rechecking keeps a confirmed receipt and records the unsuccessful review separately", async (t) => {
  const panel = await setup(t, (input) => input.mode === "claim" ?
    checked(input, "claimed", 100) : checked(input, "unknown", null),
  undefined, async ({ mode }) => mode === "claim" ? { status: "claimed", amount: 20 } :
    { status: "unknown", detail: "已复核，未找到入口" });
  const ids = ["wps", "workbuddy"];
  const original = (await panel.act("claim", ids)).results;
  panel.setTime("2026-12-03T15:52:02Z");
  const reviewed = (await panel.act("check", ids)).results;
  assert.deepEqual(reviewed.map(({ status, amount }) => [status, amount]), [["claimed", 100], ["claimed", 20]]);
  assert.deepEqual(reviewed.map(({ at }) => at), original.map(({ at }) => at));
  assert.ok(reviewed.every(({ review }) => review.status === "unknown" && review.at === "2026-12-03T15:52:02.000Z"));
  assert.ok((await panel.getState()).records.every(({ review }) => review.status === "unknown"));
});

test("legacy login guesses are reclassified and verified login evidence stays explicit", async (t) => {
  const panel = await setup(t, (input) => ({
    results: input.platforms.map(({ id }) => ({ id, status: "login", authEvidence: "official_login", detail: "测试登录表单" })),
  }), {
    accounts: { xiaoyunque: { status: "login", binding: "a" } },
    records: [{ id: "xiaoyunque", status: "login", day: "2026-12-03", binding: "a", mode: "claim" }],
    pending: [],
  });
  const state = await panel.getState();
  assert.equal(state.accounts.xiaoyunque.status, "unknown");
  assert.equal(state.records[0].status, "unknown");
  const checked = await panel.act("check", ["xiaoyunque"]);
  assert.equal(checked.results[0].status, "login");
  assert.equal((await panel.getState()).accounts.xiaoyunque.authEvidence, "official_login");
});

test("a manual login confirmation stays connected through an unknown reward result", async (t) => {
  const panel = await setup(t, (input, count) => count === 1 ? checked(input, "unknown", null) : {
    results: input.platforms.map(({ id }) => ({ id, status: "login", authEvidence: "official_login" })),
  });
  await panel.act("confirm-session", ["jiaotu"]);
  assert.equal(panel.calls.length, 0);
  assert.deepEqual((await panel.getState()).records, []);
  await panel.act("check", ["jiaotu"]);
  const after = await panel.getState();
  assert.equal(after.accounts.jiaotu.status, "connected");
  assert.equal(after.accounts.jiaotu.source, "user");
  assert.equal(after.records[0].status, "unknown");
  await panel.act("check", ["jiaotu"]);
  assert.equal((await panel.getState()).accounts.jiaotu.status, "login");
});

test("returning from a login handoff records the user's confirmation separately from the reward", async (t) => {
  const panel = await setup(t, (input) => input.mode === "connect" ? { awaitingLogin: true } :
    checked(input, "unknown", null));
  await panel.act("connect", ["xiaoyunque"]);
  await panel.act("resume", [], { body: { confirmSession: true } });
  const state = await panel.getState();
  assert.equal(state.accounts.xiaoyunque.source, "user");
  assert.equal(state.accounts.xiaoyunque.status, "connected");
  assert.equal(state.records[0].status, "unknown");
  assert.equal(state.pending.length, 0);
});

test("site account evidence connects a platform without generating an arrival", async (t) => {
  const panel = await setup(t, (input) => ({
    results: input.platforms.map(({ id }) => ({ id, status: "unknown", sessionEvidence: "account_interface" })),
  }));
  await panel.act("check", ["jiaotu"]);
  const state = await panel.getState();
  assert.equal(state.accounts.jiaotu.status, "connected");
  assert.equal(state.accounts.jiaotu.source, "site");
  assert.equal(state.records[0].status, "unknown");
});
