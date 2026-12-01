import { NextResponse, type NextRequest } from "next/server";
import { toHttpError } from "@/server/erp/engine";
import { acceptInvite, inviteInfo } from "@/server/users";

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/** Public (the invitee has no session yet). The unguessable token in the link is the credential. */

/** GET /api/invite?token=… — who the invitation is for, or why it can't be used. */
export async function GET(req: NextRequest) {
  try {
    return json(await inviteInfo(req.nextUrl.searchParams.get("token")));
  } catch (error) {
    const e = toHttpError(error);
    return json({ error: e.error }, e.status);
  }
}

/** POST /api/invite { token, code } — verify the 6-digit code and create the account. */
export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    return json(await acceptInvite(body.token, body.code));
  } catch (error) {
    const e = toHttpError(error);
    return json({ error: e.error }, e.status);
  }
}
