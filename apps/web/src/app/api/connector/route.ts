import { NextResponse, type NextRequest } from "next/server";
import { getAuth, getSessionUser } from "@/server/auth";
import { accessRows, globalRole, globalRoleRows, listCompanies } from "@/server/companies";
import { toHttpError } from "@/server/erp/engine";
import { ANY, blockedUsers, clearPolicy, connections, logCall, policyRows, readLog, revokeTokens, savePolicy, setBlocked } from "@/server/mcp/policy";

/**
 * CEO-only connector (MCP) administration.
 *   GET  /api/connector                 → users, companies, permission rules, blocked users, connected apps
 *   GET  /api/connector?view=log&…      → connector audit log (filters: user, company, tool, op, outcome, from, to, text, limit, offset)
 *   POST /api/connector {action: "savePolicy", user, company, perms} | {action: "clearPolicy", user, company}
 *        {action: "block" | "unblock" | "revoke", user}
 * `user` / `company` may be "*" (everyone / all companies).
 */
const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

async function ceo(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return { error: json({ error: "Sign in required" }, 401) };
  if ((await globalRole(user.id)) !== "ceo") return { error: json({ error: "Only the CEO can manage the connector" }, 403) };
  return { user };
}

export async function GET(req: NextRequest) {
  try {
    const { user, error } = await ceo(req);
    if (error) return error;
    const p = req.nextUrl.searchParams;
    if (p.get("view") === "log") {
      const num = (k: string) => (p.get(k) ? Number(p.get(k)) : undefined);
      const str = (k: string) => p.get(k) || undefined;
      return json(
        await readLog({ user: str("user"), company: str("company"), tool: str("tool"), op: str("op"), outcome: str("outcome"), from: str("from"), to: str("to"), text: str("text"), limit: num("limit"), offset: num("offset") }),
      );
    }
    const ctx = await getAuth().$context;
    const users = (await ctx.internalAdapter.listUsers(1000, 0, { field: "createdAt", direction: "asc" })) as { id: string; name: string; email: string; image?: string | null }[];
    const roles = await globalRoleRows();
    const access = await accessRows();
    const blocked = await blockedUsers();
    return json({
      me: user.id,
      companies: (await listCompanies()).map((c) => ({ id: c.id, name: c.name })),
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        image: u.image ?? null,
        globalRole: roles.get(u.id) ?? null,
        access: access.filter((a) => a.userId === u.id).map((a) => ({ companyId: a.companyId, role: a.role })),
        blocked: blocked.get(u.id) ?? null,
      })),
      policies: await policyRows(),
      connections: await connections(),
    });
  } catch (e) {
    const err = toHttpError(e);
    return json({ error: err.error }, err.status);
  }
}

export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
    const { user, error } = await ceo(req);
    if (error) return error;
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const target = String(body.user ?? "");
    const company = String(body.company ?? ANY);
    const ctx = await getAuth().$context;
    const known = target === ANY || !!(await ctx.internalAdapter.findUserById(target));
    if (!target || !known) return json({ error: "User not found" }, 404);
    if (company !== ANY && !(await listCompanies()).some((c) => c.id === company)) return json({ error: "Company not found" }, 404);
    const me = (await ctx.internalAdapter.findUserById(user.id)) as { email?: string } | null;
    const record = (action: string, extra: Record<string, unknown> = {}) =>
      logCall({ userId: user.id, userEmail: me?.email ?? null, clientId: null, clientName: "Connector settings", tool: "settings", action, companyId: company === ANY ? null : company, outcome: "ok", args: { user: target, company, ...extra } });
    let result: Record<string, unknown> = { ok: true };
    switch (body.action) {
      case "savePolicy":
        await savePolicy(user.id, target, company, body.perms);
        await record("savePolicy", { perms: body.perms });
        break;
      case "clearPolicy":
        await clearPolicy(target, company);
        await record("clearPolicy");
        break;
      case "block":
      case "unblock":
        if (target === ANY) return json({ error: "Choose one person" }, 400);
        if (target === user.id && body.action === "block") return json({ error: "You can't turn the connector off for yourself" }, 400);
        await setBlocked(user.id, target, body.action === "block");
        await record(String(body.action));
        break;
      case "revoke": {
        if (target === ANY) return json({ error: "Choose one person" }, 400);
        const revoked = await revokeTokens(target);
        await record("revoke", { revoked });
        result = { ok: true, revoked };
        break;
      }
      default:
        return json({ error: "Unknown action" }, 400);
    }
    return json(result);
  } catch (e) {
    const err = toHttpError(e);
    return json({ error: err.error }, err.status);
  }
}
