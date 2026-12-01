import "server-only";
import type { NextRequest } from "next/server";

/** Public origin of the app (BETTER_AUTH_URL in production, the request origin otherwise). */
export function origin(req: NextRequest) {
  const env = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");
  return env || req.nextUrl.origin;
}

export function authServerMetadata(base: string) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/api/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["erp"],
  };
}

export function resourceMetadata(base: string) {
  return {
    resource: `${base}/api/mcp`,
    authorization_servers: [base],
    scopes_supported: ["erp"],
    bearer_methods_supported: ["header"],
    resource_name: "Smarty ERP",
  };
}

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS, DELETE",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};
