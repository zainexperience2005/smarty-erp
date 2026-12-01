import "server-only";
import { notify } from "../activity";
import { getPool } from "../db";
import { sendAgentBudgetEmail } from "../mail";
import { wouldExceedAgentBudget } from "./cost";
import type { AgentSettings } from "./settings";

/**
 * Budget alerts (CLAUDE.md §7.7, Phase 10.7). After a run, compare this month's spend (Pakistan
 * time) with the company budget and the user's budget; each threshold (default 50 / 80 / 100 %)
 * alerts the recipients chosen in Agent settings once per month. Sent alerts are remembered in the
 * agent_budget_alerts table, whose unique key prevents duplicate claims.
 */
const usd = (micro: bigint) => `$${(Number(micro) / 1_000_000).toFixed(2)}`;

/** Thresholds newly reached, given spend before and after this run. */
export function crossed(thresholds: number[], budget: bigint, before: bigint, after: bigint): number[] {
  if (budget <= BigInt(0)) return [];
  const hundred = BigInt(100);
  return [...thresholds].sort((a, b) => a - b).filter((t) => after * hundred >= budget * BigInt(t) && before * hundred < budget * BigInt(t));
}

export function hardBudgetExceeded(settings: Pick<AgentSettings, "budgetMode" | "monthlyBudgetMicroUsd" | "perUserBudgetMicroUsd">, spend: { company: string; member: string }, estimate: bigint) {
  if (settings.budgetMode !== "hard-stop") return false;
  const exceeds = (limit: number | null, used: string) => limit !== null &&
    wouldExceedAgentBudget({ limit: BigInt(limit), used: BigInt(used), reserved: 0n }, estimate);
  return exceeds(settings.monthlyBudgetMicroUsd, spend.company) || exceeds(settings.perUserBudgetMicroUsd, spend.member);
}

export async function budgetAlerts(settings: AgentSettings, owners: string[], user: { id: string; name: string }, run: string) {
  try {
    const pool = getPool();
    const { rows: [spend] } = await pool.query<{ company: string; member: string; month: string }>(
      `SELECT COALESCE(sum(cost_micro_usd),0)::text AS company, COALESCE(sum(cost_micro_usd) FILTER (WHERE user_id=$1),0)::text AS member,
         to_char(anchor.period AT TIME ZONE 'Asia/Karachi','YYYY-MM') AS month
       FROM (SELECT date_trunc('month', created, 'Asia/Karachi') AS period FROM agent_runs WHERE id=$2) anchor
       LEFT JOIN agent_runs r ON r.created >= anchor.period
         AND r.created < ((anchor.period AT TIME ZONE 'Asia/Karachi') + interval '1 month') AT TIME ZONE 'Asia/Karachi'
       GROUP BY anchor.period`,
      [user.id, run],
    );
    if (!spend) return;
    const scopes: { key: string; label: string; budget: bigint | null; spent: bigint; extra: string[] }[] = [
      { key: "company", label: "company", budget: settings.monthlyBudgetMicroUsd !== null ? BigInt(settings.monthlyBudgetMicroUsd) : null, spent: BigInt(spend.company), extra: [] },
      { key: `user:${user.id}`, label: `${user.name}'s`, budget: settings.perUserBudgetMicroUsd !== null ? BigInt(settings.perUserBudgetMicroUsd) : null, spent: BigInt(spend.member), extra: [user.id] },
    ];
    const r = settings.alertRecipients;
    const recipients = [...new Set([...(r.allOwners ? owners : []), ...r.users])];
    for (const s of scopes) {
      if (s.budget === null) continue;
      for (const t of crossed(settings.warningThresholds, s.budget, 0n, s.spent)) {
        // Claim the alert first; a second run crossing the same line finds it and stays quiet.
        const claimed = await pool.query(
          `INSERT INTO agent_budget_alerts(period,threshold,scope,subject)
           VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          [spend.month, t, s.key === "company" ? "company" : "user", s.key === "company" ? "" : user.id],
        );
        if (!claimed.rowCount) continue;
        const stopped = t >= 100 && settings.budgetMode === "hard-stop";
        const title = `Smarty AI ${s.label} budget: ${t}% used`;
        const body = `${usd(s.spent)} of ${usd(s.budget)} this month${stopped ? " — the agent is stopped until an owner raises the budget" : ""}.`;
        const to = [...new Set([...recipients, ...s.extra])];
        if (r.channels.includes("in-app")) await notify(to, { kind: "agent-budget", title, body, link: "/app/agent" });
        if (r.channels.includes("email")) {
          const { rows } = await pool.query<{ email: string }>('SELECT email FROM "user" WHERE id = ANY($1::text[])', [to]);
          const emails = [...new Set([...rows.map((x) => x.email), ...r.emails])];
          const budget = s.budget;
          await Promise.allSettled(
            emails.map((email) =>
              sendAgentBudgetEmail({ to: email, scope: s.label, percent: t, spent: usd(s.spent), budget: usd(budget), month: spend.month, hardStop: settings.budgetMode === "hard-stop", link: `${process.env.BETTER_AUTH_URL ?? ""}/app/agent` }),
            ),
          );
        }
      }
    }
  } catch (e) {
    console.error("[agent] budget alert failed", e instanceof Error ? e.name : e);
  }
}
