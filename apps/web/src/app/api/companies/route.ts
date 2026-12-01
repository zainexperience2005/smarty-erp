import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { COMPANY_COOKIE, companiesFor, createCompany, globalRole, renameCompany } from "@/server/companies";
import { toHttpError } from "@/server/erp/engine";

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** GET /api/companies — companies the signed-in user can open, the current one and their role. */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return json({ error: "Sign in required" }, 401);
    const companies = await companiesFor(user.id);
    return json({
      current: user.companyId ?? null,
      role: user.role ?? null,
      globalRole: await globalRole(user.id),
      companies: companies.map((c) => ({ id: c.id, name: c.name, role: c.role })),
    });
  } catch (error) {
    const e = toHttpError(error);
    return json({ error: e.error }, e.status);
  }
}

/**
 * POST /api/companies
 *   { action: "switch", id } — opens another company (sets the company cookie)
 *   { action: "create", name } · { action: "rename", id, name } — CEO only
 */
export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
    const user = await getSessionUser(req.headers);
    if (!user) return json({ error: "Sign in required" }, 401);
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (body.action === "switch") {
      const id = String(body.id ?? "");
      const list = await companiesFor(user.id);
      const c = list.find((x) => x.id === id);
      if (!c) return json({ error: "You don't have access to this company" }, 403);
      const res = json({ id: c.id, name: c.name, role: c.role });
      res.cookies.set(COMPANY_COOKIE, c.id, { path: "/", sameSite: "lax", httpOnly: false, secure: req.nextUrl.protocol === "https:", maxAge: 60 * 60 * 24 * 365 });
      return res;
    }
    if ((await globalRole(user.id)) !== "ceo") return json({ error: "Only the CEO can create or rename companies" }, 403);
    if (body.action === "create") {
      const c = await createCompany(String(body.name ?? ""), user.id);
      const res = json({ id: c.id, name: c.name });
      res.cookies.set(COMPANY_COOKIE, c.id, { path: "/", sameSite: "lax", httpOnly: false, secure: req.nextUrl.protocol === "https:", maxAge: 60 * 60 * 24 * 365 });
      return res;
    }
    if (body.action === "rename") {
      await renameCompany(String(body.id ?? ""), String(body.name ?? ""));
      return json({ ok: true });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    const e = toHttpError(error);
    return json({ error: e.error }, e.status);
  }
}
