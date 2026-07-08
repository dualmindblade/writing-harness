import fs from "node:fs";
import path from "node:path";
import { RUNS_DIR, priceFor, CACHE_READ_MULT, CACHE_WRITE_MULT, WEB_SEARCH_COST, BUDGET_CAP_USD } from "./config.js";

const LEDGER_PATH = path.join(RUNS_DIR, "ledger.jsonl");

export interface LedgerEntry {
  ts: string;
  provider: "anthropic" | "openai" | "gemini";
  model: string;
  purpose: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  webSearches?: number;
  costUSD: number;
}

export function computeCost(e: Omit<LedgerEntry, "ts" | "costUSD">): number {
  const p = priceFor(e.model);
  let cost =
    (e.inputTokens / 1e6) * p.in +
    (e.outputTokens / 1e6) * p.out +
    ((e.cacheReadTokens ?? 0) / 1e6) * p.in * CACHE_READ_MULT +
    ((e.cacheWriteTokens ?? 0) / 1e6) * p.in * CACHE_WRITE_MULT +
    (e.webSearches ?? 0) * WEB_SEARCH_COST;
  return cost;
}

export function record(e: Omit<LedgerEntry, "ts" | "costUSD">): LedgerEntry {
  const entry: LedgerEntry = { ts: new Date().toISOString(), costUSD: computeCost(e), ...e };
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  fs.appendFileSync(LEDGER_PATH, JSON.stringify(entry) + "\n");
  return entry;
}

export function readLedger(): LedgerEntry[] {
  if (!fs.existsSync(LEDGER_PATH)) return [];
  return fs
    .readFileSync(LEDGER_PATH, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

export function totalSpend(): number {
  return readLedger().reduce((s, e) => s + e.costUSD, 0);
}

export function assertBudget(): void {
  const spent = totalSpend();
  if (spent >= BUDGET_CAP_USD) {
    throw new Error(
      `BUDGET CAP REACHED: $${spent.toFixed(2)} spent >= cap $${BUDGET_CAP_USD}. Raise BUDGET_CAP_USD to continue.`
    );
  }
}

export function summarize(): string {
  const entries = readLedger();
  const byKey = new Map<string, { calls: number; cost: number; in: number; out: number }>();
  for (const e of entries) {
    const k = `${e.model} | ${e.purpose}`;
    const cur = byKey.get(k) ?? { calls: 0, cost: 0, in: 0, out: 0 };
    cur.calls++;
    cur.cost += e.costUSD;
    cur.in += e.inputTokens + (e.cacheReadTokens ?? 0) + (e.cacheWriteTokens ?? 0);
    cur.out += e.outputTokens;
    byKey.set(k, cur);
  }
  let out = "";
  for (const [k, v] of [...byKey.entries()].sort((a, b) => b[1].cost - a[1].cost)) {
    out += `${k.padEnd(60)} calls=${String(v.calls).padStart(4)} in=${String(v.in).padStart(9)} out=${String(v.out).padStart(8)} $${v.cost.toFixed(3)}\n`;
  }
  out += `\nTOTAL: $${totalSpend().toFixed(2)} of $${BUDGET_CAP_USD} cap`;
  return out;
}
