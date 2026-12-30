import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { sample, summarize } from "../scripts/probe-ink.mjs";

const prefix = "inkmine-probe ";
const interval = 300_000;
const slots = 288;

// One JSON line per invocation. Ignore systemd lifecycle messages in journalctl -o cat.
export async function report(lines, now = Date.now()) {
  const first = Math.floor(now / interval) - slots + 1;
  const observed = new Set();
  const rows = [];
  for await (const line of lines) {
    if (!line.startsWith(prefix)) continue;
    const row = JSON.parse(line.slice(prefix.length));
    const at = Date.parse(row.startedAt);
    if (!Number.isFinite(at)) throw Error("Missing sample timestamp");
    const slot = Math.floor(at / interval);
    if (slot < first || at > now) continue;
    observed.add(slot);
    rows.push(row);
  }
  if (!rows.length) throw Error("No samples in the last 288 five-minute slots");
  const summary = summarize(rows);
  return {
    ...summary,
    windowStart: new Date(first * interval).toISOString(),
    checkedAt: new Date(now).toISOString(),
    observedSlots: observed.size,
    expectedSlots: slots,
    missingSlots: slots - observed.size,
    status: summary.status !== "ok" ? "degraded" : observed.size < slots ? "partial" : "ok"
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length === 2) {
      const row = await sample();
      console.log(prefix + JSON.stringify(row));
      if (!row.ok) process.exitCode = 2;
    } else if (process.argv.length === 3 && process.argv[2] === "--report") {
      const summary = await report(createInterface({input: process.stdin}));
      console.log(JSON.stringify(summary, null, 2));
      if (summary.status !== "ok") process.exitCode = 2;
    } else {
      throw Error("Usage: node ops/probe.mjs [--report]");
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
