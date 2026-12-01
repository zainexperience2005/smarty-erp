import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { readResource, RESOURCES, runAction, toHttpError, type Resource } from "@/server/erp/engine";

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** GET /api/erp?r=<resource> — one dataset per request so each screen loads only what it needs. */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return json({ error: "Sign in required" }, 401);
    const resource = req.nextUrl.searchParams.get("r") as Resource;
    if (!RESOURCES.includes(resource)) return json({ error: "Unknown resource" }, 400);
    return json(await readResource(resource, user));
  } catch (error) {
    const e = toHttpError(error);
    return json({ error: e.error }, e.status);
  }
}

/** POST /api/erp — every write action (create, transition, import, …). */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return json({ error: "Sign in required" }, 401);
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
    if (!(req.headers.get("content-type") ?? "").includes("application/json")) return json({ error: "JSON body required" }, 415);
    const body = await req.json().catch(() => null);
    return json(await runAction(user.id, body));
  } catch (error) {
    const e = toHttpError(error);
    return json({ error: e.error }, e.status);
  }
}
