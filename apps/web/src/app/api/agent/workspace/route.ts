import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { getPool, transaction } from "@/server/db";
import { isOwner, requireMember } from "@/server/erp/engine";
import { readSettings } from "@/server/agent/settings";
import { encryptAgentCredential } from "@/server/agent/credentials";
import { gmailComposeScope, scopeFor, workspaceOAuthConfig, workspaceScopes } from "@/server/agent/workspace";

const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const cookie = "crossy-workspace-oauth";

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  const owner = isOwner(await requireMember(), user.id);
  const pool = getPool();
  const settings = await readSettings(pool);
  const { rows } = await pool.query<{ user_id: string; email: string; connected_at: string; scopes: string[] }>(
    "SELECT user_id,email,connected_at,scopes FROM agent_workspace_connections WHERE $1 OR user_id=$2 ORDER BY connected_at DESC", [owner, user.id],
  );
  const connection = rows.find((row) => row.user_id === user.id);
  const gmailReconnect = Boolean(settings.workspaceTools.gmail && connection &&
    (!connection.scopes.includes(scopeFor("gmail")) || !connection.scopes.includes(gmailComposeScope)));
  return json({
    configured: Boolean(workspaceOAuthConfig()), enabled: settings.toolGroups.workspace, connected: Boolean(connection), gmailReconnect,
    connections: rows.map(({ user_id, email, connected_at }) => ({ user_id, email, connected_at })),
  });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  if (req.headers.get("origin") !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
  const company = await requireMember();
  const settings = await readSettings(getPool());
  const allowed = isOwner(company, user.id) || settings.access === "members" || (settings.access === "chosen" && settings.chosenUsers.includes(user.id));
  if (!settings.enabled || !settings.toolGroups.workspace || !allowed) return json({ error: "Google Workspace is unavailable for this account" }, 403);
  const oauth = workspaceOAuthConfig();
  if (!oauth) return json({ error: "Configure the Google Workspace OAuth client first" }, 503);
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: oauth.client_id, redirect_uri: oauth.redirect_uri, response_type: "code", access_type: "offline",
    prompt: "consent", login_hint: user.email, scope: workspaceScopes(settings.workspaceTools).join(" "),
    state, code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  const result = json({ url: url.href });
  result.cookies.set(cookie, encryptAgentCredential(`workspace-state:${user.id}`, JSON.stringify({ state, verifier, expires: Date.now() + 600_000 })),
    { httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:", path: "/api/agent/workspace", maxAge: 600 });
  return result;
}

export async function DELETE(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  if (req.headers.get("origin") !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
  const all = req.nextUrl.searchParams.get("all") === "true";
  if (all && !isOwner(await requireMember(), user.id)) return json({ error: "Owner access required" }, 403);
  await transaction(async (tx) => {
    const { rowCount } = await tx.query("DELETE FROM agent_workspace_connections WHERE $1 OR user_id=$2", [all, user.id]);
    if (rowCount) await tx.query("INSERT INTO audit(id,actor,action,record) VALUES($1,$2,$3,$2)", [crypto.randomUUID(), user.id, all ? "Disconnected all Google Workspace accounts" : "Disconnected Google Workspace"]);
  });
  return json({ ok: true });
}
