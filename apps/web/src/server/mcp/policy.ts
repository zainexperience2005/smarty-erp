import "server-only";
import { getPool, runInCompany } from "../db";
import { ValidationError } from "../erp/money";
import { ANY_TARGET, normalizePerms, resolveRule, type ConnectorArea, type ConnectorOp, type ConnectorPerms } from "@/erp/lib/connector-areas";

/**
 * CEO controls for the MCP connector (/api/mcp):
 *  - smarty_connector_policies: allowed ops per area, keyed (user, company) where either side can
 *    be '*'. The most specific row wins: (user, company) → (user, *) → (*, company) → (*, *).
 *    With no row at all everything is allowed (the company roles and engine rules still apply).
 *  - smarty_connector_blocked: users whose connector is turned off (no tool calls, no new tokens).
 *  - smarty_connector_log: every tool call (CEO-only audit log).
 */

export const ANY = ANY_TARGET;

let ready: Promise<void> | null = null;
export function ensureConnectorTables() {
  ready ??= runInCompany({}, async () => {
    const pool = getPool();
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_connector_policies (
      user_id text NOT NULL, company_id text NOT NULL, perms jsonb NOT NULL,
      updated_by text, updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, company_id))`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_connector_blocked (
      user_id text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
      blocked_by text, at timestamptz NOT NULL DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_connector_log (
      id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
      user_id text, user_email text, client_id text, client_name text,
      tool text NOT NULL, action text, area text, op text,
      company_id text, company_name text,
      outcome text NOT NULL CHECK (outcome IN ('ok','error','blocked')),
      message text, duration_ms integer, args jsonb)`);
    await pool.query("CREATE INDEX IF NOT EXISTS smarty_connector_log_at ON public.smarty_connector_log (at DESC)");
    await pool.query("CREATE INDEX IF NOT EXISTS smarty_connector_log_user ON public.smarty_connector_log (user_id, at DESC)");
  }).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

const q = async <T extends object>(sql: string, params: unknown[] = []) => {
  await ensureConnectorTables();
  return runInCompany({}, () => getPool().query<T & import("pg").QueryResultRow>(sql, params)).then((r) => r.rows);
};

export type PolicyRow = { userId: string; companyId: string; perms: ConnectorPerms; updatedBy: string | null; updatedAt: string };

export async function policyRows(): Promise<PolicyRow[]> {
  const rows = await q<{ user_id: string; company_id: string; perms: unknown; updated_by: string | null; updated_at: string }>(
    "SELECT user_id, company_id, perms, updated_by, updated_at FROM public.smarty_connector_policies",
  );
  return rows.map((r) => ({ userId: r.user_id, companyId: r.company_id, perms: normalizePerms(r.perms), updatedBy: r.updated_by, updatedAt: new Date(r.updated_at).toISOString() }));
}

export async function effectivePerms(userId: string, companyId: string) {
  return resolveRule(await policyRows(), userId, companyId).perms;
}

export async function savePolicy(actor: string, userId: string, companyId: string, perms: unknown) {
  if (!userId || !companyId) throw new ValidationError("Choose a user and a company");
  await q(
    `INSERT INTO public.smarty_connector_policies(user_id, company_id, perms, updated_by, updated_at) VALUES($1,$2,$3,$4,now())
     ON CONFLICT (user_id, company_id) DO UPDATE SET perms=EXCLUDED.perms, updated_by=EXCLUDED.updated_by, updated_at=now()`,
    [userId, companyId, JSON.stringify(normalizePerms(perms)), actor],
  );
}

export async function clearPolicy(userId: string, companyId: string) {
  await q("DELETE FROM public.smarty_connector_policies WHERE user_id=$1 AND company_id=$2", [userId, companyId]);
}

export async function isBlocked(userId: string): Promise<boolean> {
  return (await q("SELECT 1 FROM public.smarty_connector_blocked WHERE user_id=$1", [userId])).length > 0;
}

export async function blockedUsers(): Promise<Map<string, { by: string | null; at: string }>> {
  const rows = await q<{ user_id: string; blocked_by: string | null; at: string }>("SELECT user_id, blocked_by, at FROM public.smarty_connector_blocked");
  return new Map(rows.map((r) => [r.user_id, { by: r.blocked_by, at: new Date(r.at).toISOString() }]));
}

/** Turns the connector off (and signs out every connected client) or back on. */
export async function setBlocked(actor: string, userId: string, blocked: boolean) {
  if (blocked) {
    await q("INSERT INTO public.smarty_connector_blocked(user_id, blocked_by) VALUES($1,$2) ON CONFLICT (user_id) DO NOTHING", [userId, actor]);
    await revokeTokens(userId);
  } else await q("DELETE FROM public.smarty_connector_blocked WHERE user_id=$1", [userId]);
}

/** Revokes every connector token of a user; their apps must sign in again. Returns the count. */
export async function revokeTokens(userId: string): Promise<number> {
  const rows = await q<{ n: string }>(
    "WITH r AS (UPDATE public.smarty_oauth_tokens SET revoked=true WHERE user_id=$1 AND NOT revoked AND expires_at > now() RETURNING 1) SELECT count(*)::text AS n FROM r",
    [userId],
  ).catch(() => [{ n: "0" }]);
  return Number(rows[0]?.n ?? 0);
}

export type Connection = { userId: string; clientId: string; clientName: string; since: string; lastIssued: string };

/** Apps each user has connected (live refresh tokens), with when the latest token was issued. */
export async function connections(): Promise<Connection[]> {
  const rows = await q<{ user_id: string; client_id: string; name: string | null; since: string; last: string }>(
    `SELECT t.user_id, t.client_id, c.name, min(t.created_at) AS since, max(t.created_at) AS last
       FROM public.smarty_oauth_tokens t LEFT JOIN public.smarty_oauth_clients c ON c.id = t.client_id
      WHERE NOT t.revoked AND t.expires_at > now() AND t.kind = 'refresh'
      GROUP BY t.user_id, t.client_id, c.name`,
  ).catch(() => []);
  return rows.map((r) => ({ userId: r.user_id, clientId: r.client_id, clientName: r.name ?? "MCP client", since: new Date(r.since).toISOString(), lastIssued: new Date(r.last).toISOString() }));
}

export type LogEntry = {
  userId: string | null;
  userEmail: string | null;
  clientId: string | null;
  clientName: string | null;
  tool: string;
  action?: string | null;
  area?: ConnectorArea | null;
  op?: ConnectorOp | null;
  companyId?: string | null;
  companyName?: string | null;
  outcome: "ok" | "error" | "blocked";
  message?: string | null;
  durationMs?: number;
  args?: unknown;
};

const trimArgs = (v: unknown) => {
  try {
    const s = JSON.stringify(v ?? {});
    return s.length > 4000 ? JSON.stringify({ truncated: s.slice(0, 4000) }) : s;
  } catch {
    return "{}";
  }
};

/** Never fails the tool call: logging errors are swallowed. */
export async function logCall(e: LogEntry) {
  await q(
    `INSERT INTO public.smarty_connector_log(user_id,user_email,client_id,client_name,tool,action,area,op,company_id,company_name,outcome,message,duration_ms,args)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      e.userId,
      e.userEmail,
      e.clientId,
      e.clientName,
      e.tool,
      e.action ?? null,
      e.area ?? null,
      e.op ?? null,
      e.companyId ?? null,
      e.companyName ?? null,
      e.outcome,
      e.message ? e.message.slice(0, 1000) : null,
      e.durationMs ?? null,
      trimArgs(e.args),
    ],
  ).catch(() => undefined);
}

export type LogFilter = { user?: string; company?: string; tool?: string; op?: string; outcome?: string; from?: string; to?: string; text?: string; limit?: number; offset?: number };
export type LogRow = {
  id: string;
  at: string;
  userId: string | null;
  userEmail: string | null;
  clientName: string | null;
  tool: string;
  action: string | null;
  area: string | null;
  op: string | null;
  companyId: string | null;
  companyName: string | null;
  outcome: "ok" | "error" | "blocked";
  message: string | null;
  durationMs: number | null;
  args: unknown;
};

export async function readLog(f: LogFilter): Promise<{ total: number; rows: LogRow[] }> {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replace("?", `$${params.length}`));
  };
  if (f.user) add("user_id = ?", f.user);
  if (f.company) add("company_id = ?", f.company);
  if (f.tool) add("tool = ?", f.tool);
  if (f.op) add("op = ?", f.op);
  if (f.outcome) add("outcome = ?", f.outcome);
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) add("at >= (?::date::timestamp AT TIME ZONE 'Asia/Karachi')", f.from);
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) add("at < ((?::date + 1)::timestamp AT TIME ZONE 'Asia/Karachi')", f.to);
  if (f.text) add("(coalesce(message,'') || ' ' || coalesce(action,'') || ' ' || coalesce(args::text,'')) ILIKE ?", `%${f.text.replace(/[%_\\]/g, (m) => "\\" + m)}%`);
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const limit = Math.min(500, Math.max(1, f.limit ?? 100));
  const offset = Math.max(0, f.offset ?? 0);
  const [{ n }] = await q<{ n: string }>(`SELECT count(*)::text AS n FROM public.smarty_connector_log ${w}`, params);
  const rows = await q<{
    id: string;
    at: string;
    user_id: string | null;
    user_email: string | null;
    client_name: string | null;
    tool: string;
    action: string | null;
    area: string | null;
    op: string | null;
    company_id: string | null;
    company_name: string | null;
    outcome: LogRow["outcome"];
    message: string | null;
    duration_ms: number | null;
    args: unknown;
  }>(`SELECT * FROM public.smarty_connector_log ${w} ORDER BY at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, params);
  return {
    total: Number(n),
    rows: rows.map((r) => ({
      id: String(r.id),
      at: new Date(r.at).toISOString(),
      userId: r.user_id,
      userEmail: r.user_email,
      clientName: r.client_name,
      tool: r.tool,
      action: r.action,
      area: r.area,
      op: r.op,
      companyId: r.company_id,
      companyName: r.company_name,
      outcome: r.outcome,
      message: r.message,
      durationMs: r.duration_ms,
      args: r.args,
    })),
  };
}
