import { test } from "node:test";
import assert from "node:assert/strict";
import { report } from "./probe.mjs";

const now = Date.UTC(2026, 1, 2, 10, 0, 20);
function line(index, ok = true) {
  const sample = {
    startedAt: new Date(now - 300_000 * index).toISOString(), ok,
    commonBlock: {ok},
    heads: ["rpc-gel.inkonchain.com", "ink-rpc.publicnode.com"].map(host => ({
      host, ok: true, fresh: ok, chain: {ok: true, ms: 70}, latest: {ms: 110}, ageSeconds: 4
    })),
    quicknet: [0, 1, 2].map(() => ({ok, ms: 250}))
  };
  return "inkmine-probe " + JSON.stringify(sample);
}
test("requires a sample and rejects truncated records", async () => {
  await assert.rejects(report(["Starting...", line(288), line(-1)], now), /No samples/);
  await assert.rejects(report(["inkmine-probe {"], now), SyntaxError);
});
test("repeat runs cannot mask missing intervals", async () => {
  const data = await report(["Started", line(10), line(0), line(0)], now);
  assert.equal(data.attempts, 3);
  assert.equal(data.observedSlots, 2);
  assert.equal(data.missingSlots, 286);
  assert.equal(data.status, "partial");
});
test("full windows use probe success and latency statistics", async () => {
  const rows = Array.from({length:288}, (_,i) => line(287-i));
  const good = await report(rows, now);
  assert.equal(good.status, "ok");
  assert.equal(good.missingSlots, 0);
  assert.equal(good.quicknet[0].p95Ms, 250);
  assert.equal(good.heads[1].p95LatestMs, 110);
  rows[287] = line(0, false);
  const bad = await report(rows, now);
  assert.equal(bad.status, "degraded");
  assert.equal(bad.commonBlock.successes, 287);
  assert.equal(bad.quicknet[0].successes, 287);
});
