import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { readDailyStatus, runDaily, validApproval } from "../panel/daily.mjs";
import { beijingDay } from "../panel/platforms.mjs";
import { createPanel } from "../panel/server.mjs";

const execute = promisify(execFile);
const day = "2026-12-08";
const agreement = { version: 1, from: day, through: "2026-12-21", ids: ["monkeycode", "jimeng"] };

test("daily approval is valid only for approved platforms and a finite range of Beijing days", () => {
  assert.equal(validApproval(agreement, "2026-12-07"), false);
  assert.equal(validApproval(agreement, day), true);
  assert.equal(validApproval(agreement, "2026-12-21"), true);
  assert.equal(validApproval(agreement, "2026-12-22"), false);
  assert.equal(validApproval({ ...agreement, ids: ["unknown"] }, day), false);
  assert.equal(validApproval({ ...agreement, through: "2026-12-32" }, day), false);
});

test("agents can preview and authorize a specific set of platform IDs without opening the browser", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "credit-config-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = new URL("../panel/daily.mjs", import.meta.url);
  const call = async (...args) => {
    const result = await execute(process.execPath, [fileURLToPath(path), ...args], {
      env: { ...process.env, CREDIT_DATA_DIR: dir },
    });
    return JSON.parse(result.stdout);
  };
  const selected = "--ids=wps,xiaoyunque";
  const plan = await call("plan", selected);
  assert.deepEqual(plan.map(({ id, action }) => [id, action]), [["wps", "claim"], ["xiaoyunque", "check"]]);
  assert.equal((await call("authorize", selected, "--from=" + day, "--through=" + day, "--approved")).count, 2);
  assert.equal((await call("status")).trial.count, 2);
  await assert.rejects(call("plan", "--ids=pai"));
  await assert.rejects(call("run", "--ids", "wps", "--approved"));
});

test("the CLI can start from a linked installation directory", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "credit-linked-install-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const install = join(dir, "workbench");
  await symlink(fileURLToPath(new URL("../", import.meta.url)), install, process.platform === "win32" ? "junction" : "dir");
  const { stdout } = await execute(process.execPath, [join(install, "panel", "daily.mjs"), "plan", "--ids=wps"]);
  assert.deepEqual(JSON.parse(stdout).map(({ id }) => id), ["wps"]);
});

test("daily mode checks automatic credits, skips removed channels, and continues after a batch fails", async () => {
  const seen = [];
  const report = await runDaily({
    ids: ["workbuddy", "jimeng", "monkeycode", "modelscope", "doubao", "trae", "qoder", "minimax", "lobsterai", "skywork"], day,
    send: async (body) => {
      seen.push(body);
      if (body.ids[0] === "monkeycode") throw new Error("simulated disconnect");
      const statuses = { jimeng: "automatic" };
      return { pending: [], results: body.ids.map((id) => ({ id, day, status: statuses[id] || "permission" })) };
    },
  });
  assert.deepEqual(seen.map(({ mode, ids }) => [mode, ids[0]]),
    [["claim", "monkeycode"], ["check", "jimeng"], ["claim", "workbuddy"], ["claim", "lobsterai"]]);
  assert.ok(seen.every(({ screenshots }) => screenshots === false));
  assert.deepEqual(report.results.map(({ status }) => status),
    ["permission", "automatic", "runner-error", "permission"]);
});

test("a user-owned browser handoff leaves the client runner available", async () => {
  const seen = [];
  const report = await runDaily({
    ids: ["monkeycode", "raccoon", "workbuddy"], day,
    send: async (body) => {
      const [id] = body.ids;
      seen.push(id);
      return { pending: ["monkeycode"], results: id === "workbuddy" ? [{ id, day, status: "claimed", amount: 100 }] : [] };
    },
  });
  assert.deepEqual(seen, ["monkeycode", "workbuddy"]);
  assert.deepEqual(report.results.map(({ status }) => status), ["handoff", "handoff", "claimed"]);
});

test("the dashboard uses current same-account receipts over an older daily batch", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "credit-summary-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "records.json"), JSON.stringify({
    accounts: { wps: { binding: "active" }, coze: { binding: "changed" } },
    records: [
      { id: "wps", day, status: "claimed", amount: 100, binding: "active" },
      { id: "coze", day, status: "claimed", amount: 20, binding: "older" },
      { id: "pai", day, status: "unconfirmed", amount: null },
    ],
  }));
  const { today } = await readDailyStatus(dir, day);
  assert.deepEqual(today.results, [
    { id: "wps", status: "claimed", amount: 100 },
  ]);
});

test("the scheduled CLI does not contact providers before approval or run a duplicate same-day delivery", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "credit-daily-test-"));
  const current = beijingDay();
  let visits = 0;
  const server = createPanel({ dataDir: dir, runner: async ({ mode, day, platforms }) => {
    visits++;
    return { results: platforms.map(({ id }) => ({ id, day, status: mode === "claim" ? "claimed" : "automatic", amount: 100 })) };
  } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((finish) => server.close(finish));
    await rm(dir, { recursive: true, force: true });
  });
  const cliPath = new URL("../panel/daily.mjs", import.meta.url);
  const call = async () => {
    const result = await execute(process.execPath, [fileURLToPath(cliPath), "scheduled", "--port=" + server.address().port], {
      env: { ...process.env, CREDIT_DATA_DIR: dir },
    });
    return JSON.parse(result.stdout);
  };
  assert.equal((await call()).status, "outside-approved-dates");
  assert.equal(visits, 0);
  await writeFile(join(dir, "daily-approval.json"), JSON.stringify({ ...agreement, from: current, through: current }));
  const origin = "http://127.0.0.1:" + server.address().port;
  const events = await fetch(origin + "/api/updates", { signal: AbortSignal.timeout(3000) });
  const reader = events.body.getReader();
  const decoder = new TextDecoder();
  try {
    let received = decoder.decode((await reader.read()).value);
    const running = Promise.all([call(), call()]);
    while (!received.includes("data: daily\n\n")) {
      const event = await reader.read();
      assert.equal(event.done, false);
      received += decoder.decode(event.value);
    }
    const summary = await (await fetch(origin + "/api/daily")).json();
    const runs = await running;
    const report = runs.find((item) => item.results);
    assert.deepEqual(report.results.map(({ status }) => status), ["claimed", "automatic"]);
    assert.equal(runs.find((item) => item.status)?.status, "already-run");
    assert.equal(visits, 2);
    assert.equal(summary.trial.active, true);
    assert.deepEqual(summary.today, report);
  } finally {
    await reader.cancel();
  }
});

test("Windows scheduled cold start releases its panel and preserves the daily guard",
  { skip: process.platform !== "win32", timeout: 25000 }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "credit-cold-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const current = beijingDay();
    await writeFile(join(dir, "daily-approval.json"), JSON.stringify({
      version: 1, from: current, through: current, ids: ["wps"],
    }));
    await writeFile(join(dir, "records.json"), JSON.stringify({
      pending: [], accounts: {}, records: [{ day: current, id: "wps", status: "already", amount: 12 }],
    }));
    const probe = createPanel({ dataDir: dir });
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    const run = async () => {
      const result = await execute(process.execPath,
        [fileURLToPath(new URL("../panel/daily.mjs", import.meta.url)), "scheduled", "--port=" + port], {
          timeout: 9000, windowsHide: true,
          env: { ...process.env, CREDIT_DATA_DIR: dir, EGO_BROWSER_BIN: join(dir, "no-browser.exe"), CREDIT_DAILY_PROGRESS: "1" },
        });
      await assert.rejects(fetch("http://127.0.0.1:" + port + "/api/session", { signal: AbortSignal.timeout(1500) }),
        (error) => error.cause?.code === "ECONNREFUSED");
      return result.stdout.trim().split(/\r?\n/);
    };
    const lines = await run();
    assert.match(lines[0], /^>> .*WPS/);
    const receipt = JSON.parse(lines.at(-1)).results[0];
    assert.equal(receipt.status, "already");
    assert.equal(receipt.amount, 12);
    assert.equal(JSON.parse((await run()).at(-1)).status, "already-run");
  });

test("unlimited access needs an explicit v2 grant, a start date and a nonempty scope", () => {
  const long = { version: 2, from: day, duration: "unlimited", through: null, ids: ["wps"] };
  assert.equal(validApproval(long, "2026-12-07"), false);
  assert.equal(validApproval(long, day), true);
  assert.equal(validApproval(long, "2099-12-31"), true);
  for (const malformed of [null, {}, { ...agreement, through: null }, { ...agreement, through: undefined },
    { ...long, version: 1 }, { ...long, through: "2030-08-01" }, { ...long, duration: undefined },
    { ...long, through: undefined }, { ...long, ids: [] }, { ...long, ids: ["wps", "wps"] },
    { ...long, ids: ["unsupported"] }, { ...long, from: "2026-02-30" }]) {
    assert.equal(validApproval(malformed, day), false);
  }
});

test("the panel protects authorizations and rejects stale edits, invalid dates and unintended grants", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "credit-approval-test-"));
  const panel = createPanel({ dataDir: dir, clock: () => new Date(day + "T04:00Z") });
  t.after(async () => {
    panel.close();
    panel.closeAllConnections();
    await rm(dir, { recursive: true, force: true });
  });
  panel.listen(0, "127.0.0.1");
  await once(panel, "listening");
  const origin = "http://127.0.0.1:" + panel.address().port;
  const { key } = await (await fetch(origin + "/api/session")).json();
  const status = async () => (await fetch(origin + "/api/daily")).json();
  const post = async (body, override) => (await fetch(origin + "/api/daily/approval", {
    method: "POST", headers: { Origin: origin, "X-Panel-Key": key, "Content-Type": "application/json", ...override },
    body: JSON.stringify(body),
  })).status;
  const grant = { approved: true, from: day, duration: "unlimited", through: null, ids: ["wps"],
    revision: (await status()).revision };
  assert.equal(await post(grant, { Origin: "https://example.com" }), 403);
  assert.equal(await post(grant, { "X-Panel-Key": "wrong" }), 403);
  assert.equal(await post(grant, { "Content-Type": "text/plain" }), 403);
  for (const invalid of [{ approved: false }, { ids: [] }, { duration: "fixed" }, { through: day },
    { from: "2026-12-09", duration: "fixed", through: day }, { duration: "fixed", from: "2026-12-01", through: "2026-12-02" }]) {
    assert.equal(await post({ ...grant, ...invalid }), 400);
  }
  assert.equal((await status()).trial, null);
  assert.equal(await post(grant), 200);
  const updated = await status();
  assert.equal(updated.trial.unlimited, true);
  assert.equal(updated.trial.active, true);
  assert.deepEqual(updated.trial.ids, ["wps"]);
  assert.equal(await post({ ...grant, duration: "off" }), 400);
  assert.equal(await post({ ...grant, revision: updated.revision, duration: "fixed", through: day }), 200);
  const finite = await status();
  assert.equal(finite.trial.unlimited, false);
  assert.equal(finite.trial.active, true);
  assert.equal((await readDailyStatus(dir, "2026-12-09")).trial.active, false);
  assert.equal(await post({ approved: true, revision: finite.revision, duration: "off" }), 200);
  assert.equal((await status()).trial, null);
});

test("a scheduled run obeys explicit long-term scope and the daily guard, then skips after revocation", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "credit-unlimited-test-"));
  const visits = [];
  const panel = createPanel({ dataDir: dir, runner: async (input) => {
    visits.push(input.platforms.map(({ id }) => id));
    return { results: [{ id: "wps", status: "already", amount: 10 }] };
  } });
  t.after(async () => {
    panel.close();
    panel.closeAllConnections();
    await rm(dir, { recursive: true, force: true });
  });
  panel.listen(0, "127.0.0.1");
  await once(panel, "listening");
  const call = async (...args) => JSON.parse((await execute(process.execPath, [
    fileURLToPath(new URL("../panel/daily.mjs", import.meta.url)), ...args, "--port=" + panel.address().port,
  ], { env: { ...process.env, CREDIT_DATA_DIR: dir, CREDIT_DAILY_PROGRESS: "" } })).stdout);
  const flags = ["authorize", "--from=2000-01-01", "--unlimited"];
  await assert.rejects(call(...flags, "--ids=wps"));
  await assert.rejects(call(...flags, "--approved"));
  await assert.rejects(call(...flags, "--approved", "--ids=wps", "--through=2099-01-01"));
  assert.equal((await call(...flags, "--ids=wps", "--approved")).unlimited, true);
  assert.equal((await call("scheduled")).results[0].id, "wps");
  assert.equal((await call("scheduled")).status, "already-run");
  const { saveApproval } = await import("../panel/daily.mjs");
  await saveApproval(dir, { duration: "off", approved: true });
  assert.equal((await call("scheduled")).status, "outside-approved-dates");
  assert.deepEqual(visits, [["wps"]]);
  assert.equal((await call("status")).today.results[0].id, "wps");
});
