import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { decryptAgentCredential } from "@/server/agent/credentials";
import { getPool } from "@/server/db";
import { readSettings } from "@/server/agent/settings";
import { saveWorkspaceConnection, workspaceScopes, workspaceToken } from "@/server/agent/workspace";

export async function GET(req: NextRequest) {
  const target = new URL("/app/agent", req.nextUrl.origin);
  const cookie = "crossy-workspace-oauth";
  try {
    const user = await getSessionUser(req.headers);
    const stored = req.cookies.get(cookie)?.value;
    const code = req.nextUrl.searchParams.get("code");
    if (!user || !stored || !code) throw new Error("Missing authorization context");
    const state = JSON.parse(decryptAgentCredential(`workspace-state:${user.id}`, stored)) as { state: string; verifier: string; expires: number };
    if (state.expires < Date.now() || state.state !== req.nextUrl.searchParams.get("state")) throw new Error("Invalid OAuth state");
    const settings = await readSettings(getPool());
    if (!settings.enabled || !settings.toolGroups.workspace) throw new Error("Workspace disabled");
    const signal = AbortSignal.timeout(15_000);
    const token = await workspaceToken({ grant_type: "authorization_code", code, code_verifier: state.verifier }, signal);
    if (!token.refresh_token) throw new Error("Missing offline authorization");
    const profile = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${token.access_token}` }, signal,
    });
    const identity = await profile.json() as { email?: string; email_verified?: boolean };
    if (!profile.ok || !identity.email_verified || identity.email?.toLowerCase() !== user.email.toLowerCase())
      throw new Error("Workspace account must match ERP sign-in");
    const scopes = token.scope?.split(" ") ?? [];
    if (!workspaceScopes(settings.workspaceTools).some((scope) => scope.startsWith("https://") && scopes.includes(scope)))
      throw new Error("Workspace permissions not granted");
    await saveWorkspaceConnection(user.id, user.email, token.refresh_token, scopes);
    target.searchParams.set("workspace", "connected");
  } catch {
    target.searchParams.set("workspace", "failed");
  }
  const result = NextResponse.redirect(target);
  result.cookies.set(cookie, "", { path: "/api/agent/workspace", maxAge: 0 });
  return result;
}
