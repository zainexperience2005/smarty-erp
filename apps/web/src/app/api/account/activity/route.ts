import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { loginHistory } from "@/server/activity";

/** GET /api/account/activity — your recent sign-ins (method, device, place). */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  return NextResponse.json(await loginHistory(user.id), { headers: { "Cache-Control": "no-store" } });
}
