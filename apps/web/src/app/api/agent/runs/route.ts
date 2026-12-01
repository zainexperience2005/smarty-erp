import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { getPool } from "@/server/db";
import { readSettings } from "@/server/agent/settings";
import { isOwner, requireMember } from "@/server/erp/engine";

/**
 * Agent › Runs & usage (CLAUDE.md §7.5). Owners see every run and the company budget; members see
 * only their own runs. Costs stay integer micro-USD as text; the browser formats them.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const company = await requireMember();
  const owner = isOwner(company, user.id);
  const q = req.nextUrl.searchParams;
  const from = DAY.test(q.get("from") ?? "") ? q.get("from") : null;
  const to = DAY.test(q.get("to") ?? "") ? q.get("to") : null;
  const pool = getPool();
  const { rows: runs } = await pool.query(
    `SELECT r.id, r.created, r.user_id, COALESCE(u.name, r.user_id) AS user_name, r.model, COALESCE(m.label, r.model) AS model_label,
       r.status, r.input_tokens::text, r.output_tokens::text, r.cached_input_tokens::text, r.reasoning_tokens::text,
       r.cost_micro_usd::text, r.steps, r.tools, r.approvals_asked, r.approvals_granted, r.latency_ms, r.thread
     FROM agent_runs r LEFT JOIN "user" u ON u.id = r.user_id LEFT JOIN agent_models m ON m.id = r.model
     WHERE ($1::boolean OR r.user_id = $2)
       AND ($3::date IS NULL OR (r.created AT TIME ZONE 'Asia/Karachi')::date >= $3::date)
       AND ($4::date IS NULL OR (r.created AT TIME ZONE 'Asia/Karachi')::date <= $4::date)
     ORDER BY r.created DESC LIMIT 5000`,
    [owner, user.id, from, to],
  );
  const { rows: [month] } = await pool.query<{ spent: string; mine: string; day: number; days: number }>(
    `SELECT COALESCE(sum(cost_micro_usd),0)::text AS spent, COALESCE(sum(cost_micro_usd) FILTER (WHERE user_id=$1),0)::text AS mine,
       extract(day FROM now() AT TIME ZONE 'Asia/Karachi')::int AS day,
       extract(day FROM (date_trunc('month', now() AT TIME ZONE 'Asia/Karachi') + interval '1 month - 1 day'))::int AS days
     FROM agent_runs WHERE created >= date_trunc('month', now(), 'Asia/Karachi')`,
    [user.id],
  );
  const settings = await readSettings(pool).catch(() => null);
  return NextResponse.json(
    {
      owner,
      runs,
      month: {
        spent: owner ? month.spent : month.mine,
        day: month.day,
        days: month.days,
        budget: owner ? (settings?.monthlyBudgetMicroUsd ?? null) : (settings?.perUserBudgetMicroUsd ?? null),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
