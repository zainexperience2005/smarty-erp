import { NextResponse, type NextRequest } from "next/server";
import { exchange, OAuthError } from "@/server/mcp/oauth";
import { cors } from "@/server/mcp/urls";

/** OAuth token endpoint (authorization_code with PKCE, refresh_token). Public clients only. */
export async function POST(req: NextRequest) {
  const headers = { ...cors, "Cache-Control": "no-store" };
  try {
    const type = req.headers.get("content-type") ?? "";
    const params = type.includes("application/json")
      ? new URLSearchParams(Object.entries((await req.json().catch(() => ({}))) as Record<string, string>).map(([k, v]) => [k, String(v)]))
      : new URLSearchParams(await req.text());
    return NextResponse.json(await exchange(params), { headers });
  } catch (e) {
    const err = e instanceof OAuthError ? e : new OAuthError("server_error", "Token request failed", 500);
    if (!(e instanceof OAuthError)) console.error("[oauth] token", e);
    return NextResponse.json({ error: err.code, error_description: err.message }, { status: err.status, headers });
  }
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}
