import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { getPool } from "@/server/db";
import { isOwner, requireMember } from "@/server/erp/engine";

/** Agent › Incidents (CLAUDE.md §7.5, owners only): blocked prompts. Review is the engine action `agentIncidentReview`. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!isOwner(await requireMember(), user.id)) return NextResponse.json({ error: "Only owners can see agent incidents" }, { status: 403 });
  const { rows } = await getPool().query(
    `SELECT i.id, i.created, i.user_id, COALESCE(u.name, i.user_id) AS user_name, i.category, i.severity, i.excerpt, i.action_taken,
       i.reviewed_at, COALESCE(rv.name, i.reviewed_by) AS reviewed_by_name
     FROM agent_incidents i LEFT JOIN "user" u ON u.id=i.user_id LEFT JOIN "user" rv ON rv.id=i.reviewed_by
     ORDER BY (i.reviewed_at IS NULL) DESC, i.created DESC LIMIT 2000`,
  );
  return NextResponse.json({ incidents: rows }, { headers: { "Cache-Control": "no-store" } });
}
