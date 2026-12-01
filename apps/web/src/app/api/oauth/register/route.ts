import { NextResponse, type NextRequest } from "next/server";
import { OAuthError, registerClient } from "@/server/mcp/oauth";
import { cors } from "@/server/mcp/urls";

/** RFC 7591 dynamic client registration for MCP clients. */
export async function POST(req: NextRequest) {
  try {
    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const c = await registerClient(body);
    return NextResponse.json(
      {
        client_id: c.id,
        client_name: c.name,
        redirect_uris: c.redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        client_id_issued_at: Math.floor(Date.now() / 1000),
      },
      { status: 201, headers: cors },
    );
  } catch (e) {
    const err = e instanceof OAuthError ? e : new OAuthError("server_error", "Registration failed", 500);
    if (!(e instanceof OAuthError)) console.error("[oauth] register", e);
    return NextResponse.json({ error: err.code, error_description: err.message }, { status: err.status, headers: cors });
  }
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}
