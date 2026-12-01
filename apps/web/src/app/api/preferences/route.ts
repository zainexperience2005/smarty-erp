import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { getPreferences, savePreferences } from "@/server/preferences";

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** GET /api/preferences — the signed-in user's UI preferences (e.g. favourite reports). */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  return json(await getPreferences(user.id));
}

/** POST /api/preferences — update favourite reports or apply one personal task action. */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    return json(await savePreferences(user.id, body));
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
