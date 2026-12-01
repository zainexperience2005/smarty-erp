import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { listNotifications, markRead } from "@/server/activity";

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** GET /api/notifications — latest 50 + unread count for the signed-in user. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  return json(await listNotifications(user.id));
}

/** POST /api/notifications { action: "read", ids? } — mark some (or all) as read. */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as { action?: string; ids?: unknown };
  if (body.action !== "read") return json({ error: "Unknown action" }, 400);
  await markRead(user.id, body.ids);
  return json(await listNotifications(user.id));
}
