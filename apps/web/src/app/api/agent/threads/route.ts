import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { listThreads } from "@/server/agent/threads";

/** The signed-in user's agent conversations, newest first (`?archived=1` for the archived ones). */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  return NextResponse.json({ threads: await listThreads(user.id, { archived: req.nextUrl.searchParams.get("archived") === "1" }) }, { headers: { "Cache-Control": "no-store" } });
}
