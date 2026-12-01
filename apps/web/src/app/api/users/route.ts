import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { toHttpError } from "@/server/erp/engine";
import { addUser, removeTeamUser, teamView, updateUser } from "@/server/team";

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** GET /api/users — people, their roles per company and refused sign-ins (CEO, accountants, admins). */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return json({ error: "Sign in required" }, 401);
    return json(await teamView(user.id));
  } catch (error) {
    const e = toHttpError(error);
    return json({ error: e.error }, e.status);
  }
}

/**
 * POST /api/users
 *   { action: "add", email, name?, globalRole?, access: [{companyId, role}] }
 *   { action: "update", id, globalRole?, access } · { action: "remove", id }
 */
export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
    const user = await getSessionUser(req.headers);
    if (!user) return json({ error: "Sign in required" }, 401);
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    switch (body.action) {
      case "add":
        return json(await addUser(user.id, user.name || user.email, body));
      case "update":
        return json(await updateUser(user.id, body));
      case "remove":
        return json(await removeTeamUser(user.id, body));
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (error) {
    const e = toHttpError(error);
    return json({ error: e.error }, e.status);
  }
}
