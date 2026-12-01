import "server-only";
import { createMCPClient } from "@ai-sdk/mcp";
import { fmt, outstanding } from "../../erp/lib/format";
import type { ErpData } from "../../erp/lib/types";
import { loadErpData } from "../assistant/data";
import { getPool } from "../db";
import { requireMember } from "../erp/engine";
import { readSettings } from "./settings";
import { scopeFor, workspaceAccess } from "./workspace";

type Job = "briefing" | "cash" | "anomalies" | "budget";

function dateInPakistan(time: number) {
  return new Date(time).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
}

export function summarizeBooks(job: Exclude<Job, "budget">, books: Pick<ErpData, "documents" | "matches" | "bankCategories" | "statements" | "accounts" | "ledger" | "allocations">, day: string, weekStart: string) {
  const posted = books.documents.filter((doc) => doc.status === "Posted" && doc.date <= day);
  const matched = new Set(books.matches.map((line) => line.statement));
  const categorized = new Set(books.bankCategories.map((row) => row.statement));
  const unmatched = books.statements.filter((line) => line.date <= day && !matched.has(line.id) && !categorized.has(line.id)).length;
  if (job === "briefing") {
    const overdue = (type: string) => posted.filter((doc) => doc.type === type && (doc.data.due ?? doc.date) < day && outstanding(books, doc, day) > 0).length;
    return { title: "Daily finance briefing", body: `${overdue("Invoice")} overdue invoices · ${overdue("Bill")} overdue bills · ${unmatched} bank lines for review.`, link: "/app/homepage" };
  }
  if (job === "cash") {
    const accounts = new Set(books.accounts.filter((account) => account.type === "Bank" && account.currency === "PKR").map((account) => account.id));
    let balance = 0, opening = 0;
    for (const line of books.ledger) {
      if (!accounts.has(line.account) || line.date > day) continue;
      const net = line.debit - line.credit;
      balance += net;
      if (line.date < weekStart) opening += net;
    }
    return { title: "Weekly cash summary", body: `PKR bank accounts · Closing ${fmt(balance)} · Net movement ${fmt(balance - opening)} since ${weekStart}.`, link: "/app/cashflow" };
  }
  const keys = new Set<string>();
  let duplicates = 0;
  for (const doc of posted) {
    const reference = doc.data.reference?.trim().toLowerCase();
    if (doc.type !== "Bill" || !doc.party || !reference) continue;
    const key = JSON.stringify([doc.party, reference]);
    if (keys.has(key)) duplicates++;
    keys.add(key);
  }
  const expenses = posted.filter((doc) => doc.type === "Expense");
  const earlier = expenses.filter((doc) => doc.date < weekStart);
  const baseline = earlier.length ? earlier.reduce((sum, doc) => sum + doc.base, 0) / earlier.length : null;
  const unusual = baseline == null ? 0 : expenses.filter((doc) => doc.date >= weekStart && doc.base > baseline * 3).length;
  return { title: "Finance anomaly scan", body: `${duplicates} bill references repeated · ${unusual} recent expenses over 3× the prior average · ${unmatched} unmatched bank lines.`, link: "/app/agent" };
}

export async function deliverScheduledAgentJob(job: Job, timestamp: number) {
  const pool = getPool();
  const settings = await readSettings(pool);
  if (!settings.enabled || !settings.toolGroups.scheduled) return { skipped: true };
  const company = await requireMember();
  const day = dateInPakistan(timestamp);
  const owners = [...new Set([company.owner, ...(company.owners ?? [])].filter(Boolean))];
  let notification: { title: string; body: string; link: string };
  if (job === "budget") {
    const { rows: [{ spent }] } = await pool.query<{ spent: string }>(
      `SELECT COALESCE(sum(cost_micro_usd),0)::text AS spent FROM agent_runs
       WHERE created >= date_trunc('month', $1::timestamptz, 'Asia/Karachi')
         AND created <= $1::timestamptz`, [new Date(timestamp).toISOString()],
    );
    const budget = settings.monthlyBudgetMicroUsd;
    notification = { title: "Agent budget check", body: `Month to date USD ${(Number(spent) / 1e6).toFixed(2)}${budget ? ` of USD ${(budget / 1e6).toFixed(2)}` : ""}.`, link: "/app/agent/runs" };
  } else {
    const books = await loadErpData({ id: company.owner, name: "Smarty AI", email: "" });
    notification = summarizeBooks(job, books, day, dateInPakistan(timestamp - 6 * 86_400_000));
  }
  const result = await pool.query(
    `INSERT INTO notifications(id,user_id,kind,title,body,link)
     SELECT 'agent-scheduled-' || $1 || '-' || $2 || '-' || recipient, recipient, 'agent-scheduled', $3, $4, $5
     FROM unnest($6::text[]) AS recipient ON CONFLICT(id) DO NOTHING`,
    [job, day, notification.title, notification.body, notification.link, owners],
  );
  let document: "skipped" | "updated" | "failed" = "skipped";
  if (settings.toolGroups.workspace && settings.workspaceTools.docs && settings.scheduledDocId &&
      settings.scheduledDocOwner && owners.includes(settings.scheduledDocOwner)) {
    const actor = settings.scheduledDocOwner;
    const docId = settings.scheduledDocId;
    const signal = AbortSignal.timeout(15_000);
    try {
      const access = await workspaceAccess(actor, signal);
      if (!access?.scopes.includes(scopeFor("docs"))) throw new Error("Docs connection required");
      const client = await createMCPClient({
        transport: { type: "http", url: "https://docsmcp.googleapis.com/mcp/v1self", headers: { Authorization: `Bearer ${access.token}` },
          fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal }) },
      });
      try {
        const claim = await pool.query(
          "INSERT INTO audit(id,actor,action,record,detail) VALUES($1,$2,'Scheduled Google Docs summary requested',$3,$4) ON CONFLICT DO NOTHING",
          [`agent-scheduled-doc-${job}-${day}`, actor, docId, notification.title],
        );
        if (claim.rowCount) {
          const response = await client.callTool({ name: "update_doc", arguments: {
            documentId: docId, requests: [{ insertText: { endOfSegmentLocation: {}, text: `\n${day} · ${notification.title}\n${notification.body}\n` } }],
          } });
          if (response.isError) throw new Error("Docs rejected the summary");
          document = "updated";
        }
      } finally {
        await client.close();
      }
    } catch {
      document = "failed";
    }
  }
  return { notified: result.rowCount ?? 0, document };
}
