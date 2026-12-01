import "server-only";
import { Inngest } from "inngest";
import { deliverScheduledAgentJob } from "./agent/scheduled";
import { readSettings } from "./agent/settings";
import { pruneThreads } from "./agent/threads";
import { listCompanies } from "./companies";
import { getPool, runInCompany } from "./db";
import { runScheduledRecurring } from "./erp/engine";

/**
 * Background jobs (Inngest). Served at /api/inngest; in production Inngest signs every call with
 * INNGEST_SIGNING_KEY (set by the Inngest Vercel integration), so the route needs no session.
 */
export const inngest = new Inngest({ id: "crossy-erp" });

/** Runs a job once per company, each in its own schema; one company's failure does not stop the rest. */
async function everyCompany<T>(fn: () => Promise<T>) {
  const out: Record<string, T | { error: string }> = {};
  for (const c of await listCompanies()) {
    try {
      out[c.name] = await runInCompany({ schema: c.schema, companyId: c.id, companyName: c.name }, fn);
    } catch (e) {
      out[c.name] = { error: String((e as Error)?.message ?? e) };
    }
  }
  return out;
}

/** Recurring transactions: creates every due Scheduled template each morning, Pakistan time. */
export const recurringTransactions = inngest.createFunction(
  { id: "recurring-transactions", name: "Recurring transactions", triggers: [{ cron: "TZ=Asia/Karachi 0 6 * * *" }] },
  async ({ step }) => step.run("create-due-transactions", () => everyCompany(() => runScheduledRecurring())),
);

export const agentRetention = inngest.createFunction(
  { id: "agent-retention", name: "Agent conversation retention", triggers: [{ cron: "TZ=Asia/Karachi 30 6 * * *" }] },
  async ({ step }) => step.run("prune-agent-conversations", () => everyCompany(async () => {
    const settings = await readSettings(getPool());
    return { deleted: await pruneThreads(settings.dataRetentionDays) };
  })),
);

const agentJobs = [
  ["briefing", "30 7 * * *"],
  ["cash", "0 8 * * 1"],
  ["anomalies", "30 8 * * 1"],
  ["budget", "0 9 * * *"],
] as const;

export const functions = [recurringTransactions, agentRetention, ...agentJobs.map(([job, cron]) => inngest.createFunction(
  { id: `agent-${job}`, triggers: [{ cron: `TZ=Asia/Karachi ${cron}` }] },
  async ({ event, step }) => step.run("deliver-summary", () => everyCompany(() => deliverScheduledAgentJob(job, event.ts ?? Date.now()))),
))];
