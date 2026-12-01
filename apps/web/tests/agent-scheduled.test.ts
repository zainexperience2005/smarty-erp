import { afterAll, beforeAll, expect, it } from "vitest";
import type pg from "pg";
import { freshDatabase } from "./helpers";
import { requireOwner, runAction } from "@/server/erp/engine";
import { deliverScheduledAgentJob, summarizeBooks } from "@/server/agent/scheduled";
import type { Doc } from "@/erp/lib/types";

/** Phase 10.10: each scheduled agent job runs end to end against real books and notifies owners once per day. */
const owner = "scheduled-owner";
const at = Date.parse("2026-11-27T03:00:00Z"); // 08:00 in Karachi
let pool: pg.Pool;

beforeAll(async () => {
  pool = await freshDatabase();
  await requireOwner(owner);
  for (let group = 0; group < 6; group++) await runAction(owner, { action: "demoStep", group, date: "2026-11-15" });
});
afterAll(async () => {
  await pool.end();
});

const notifications = () =>
  pool.query<{ id: string; user_id: string; title: string; body: string; link: string }>(
    "SELECT id,user_id,title,body,link FROM notifications WHERE kind='agent-scheduled' ORDER BY id",
  );

it("does nothing while the agent or the scheduled tool group is off", async () => {
  expect(await deliverScheduledAgentJob("briefing", at)).toEqual({ skipped: true });
  await pool.query(`UPDATE agent_settings SET data = data || '{"enabled":true}'::jsonb WHERE id='company'`);
  expect(await deliverScheduledAgentJob("briefing", at)).toEqual({ skipped: true }); // scheduled group still off
  expect((await notifications()).rows).toEqual([]);
});

it("delivers the briefing, cash summary, anomaly scan and budget check to owners once per day", async () => {
  await pool.query(
    `UPDATE agent_settings SET data = data || '{"enabled":true,"toolGroups":{"read":true,"write":false,"workspace":false,"scheduled":true}}'::jsonb WHERE id='company'`,
  );
  await pool.query(
    "INSERT INTO agent_runs(id,user_id,model,provider,status,cost_micro_usd,created) SELECT 'scheduled-run',$1,id,provider,'ok',1250000,'2026-11-20T10:00:00Z' FROM agent_models LIMIT 1",
    [owner],
  );

  for (const job of ["briefing", "cash", "anomalies", "budget"] as const)
    expect(await deliverScheduledAgentJob(job, at), job).toEqual({ notified: 1, document: "skipped" });

  const { rows } = await notifications();
  expect(rows.map((r) => [r.id, r.user_id, r.title, r.link])).toEqual([
    [`agent-scheduled-anomalies-2026-11-27-${owner}`, owner, "Finance anomaly scan", "/app/agent"],
    [`agent-scheduled-briefing-2026-11-27-${owner}`, owner, "Daily finance briefing", "/app/homepage"],
    [`agent-scheduled-budget-2026-11-27-${owner}`, owner, "Agent budget check", "/app/agent/runs"],
    [`agent-scheduled-cash-2026-11-27-${owner}`, owner, "Weekly cash summary", "/app/cashflow"],
  ]);
  const body = Object.fromEntries(rows.map((r) => [r.title, r.body]));
  expect(body["Daily finance briefing"]).toMatch(/^\d+ overdue invoices · \d+ overdue bills · \d+ bank lines for review\.$/);
  expect(body["Weekly cash summary"]).toMatch(/^PKR bank accounts · Closing -?[\d,]+\.\d{2} · Net movement -?[\d,]+\.\d{2} since 2026-11-21\.$/);
  expect(body["Finance anomaly scan"]).toMatch(/^\d+ bill references repeated · \d+ recent expenses over 3× the prior average · \d+ unmatched bank lines\.$/);
  expect(body["Agent budget check"]).toBe("Month to date USD 1.25.");

  // A retried Inngest run on the same day does not notify twice.
  for (const job of ["briefing", "cash", "anomalies", "budget"] as const)
    expect(await deliverScheduledAgentJob(job, at), job).toEqual({ notified: 0, document: "skipped" });
  expect((await notifications()).rows).toHaveLength(4);
});

it("flags repeated supplier bill references and expenses over 3× the earlier average", () => {
  const doc = (id: string, type: string, date: string, base: number, data: Record<string, string> = {}, party: string | null = null) =>
    ({ id, type, status: "Posted", date, base, data, party }) as unknown as Doc;
  const books = {
    matches: [], bankCategories: [], statements: [], accounts: [], ledger: [], allocations: [],
    documents: [
      doc("b1", "Bill", "2026-11-02", 5_000, { reference: "INV-77" }, "sup-a"),
      doc("b2", "Bill", "2026-11-20", 5_000, { reference: " inv-77 " }, "sup-a"), // same supplier, same reference
      doc("b3", "Bill", "2026-11-20", 5_000, { reference: "INV-77" }, "sup-b"), // other supplier: not a duplicate
      doc("e1", "Expense", "2026-11-01", 1_000),
      doc("e2", "Expense", "2026-11-05", 3_000), // earlier average 2,000
      doc("e3", "Expense", "2026-11-24", 6_500), // > 3× → unusual
      doc("e4", "Expense", "2026-11-25", 5_000), // ≤ 3×
      { ...doc("e5", "Expense", "2026-11-26", 90_000), status: "Draft" } as Doc, // not posted: ignored
    ],
  } as Parameters<typeof summarizeBooks>[1];
  expect(summarizeBooks("anomalies", books, "2026-11-27", "2026-11-21").body)
    .toBe("1 bill references repeated · 1 recent expenses over 3× the prior average · 0 unmatched bank lines.");
});
