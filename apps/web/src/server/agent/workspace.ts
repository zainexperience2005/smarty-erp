import "server-only";
import { z } from "zod";
import { getPool, transaction } from "../db";
import { decryptAgentCredential, encryptAgentCredential } from "./credentials";

export const workspaceServices = {
  // Tool names as published by Google (drivemcp /mcp/v1self toolset). create_file is added as a
  // write when the connection also has drive.file (see workspace-tools.ts).
  drive: { host: "drivemcp.googleapis.com", scope: "drive.readonly", read: ["search_files", "list_recent_files", "get_file_metadata", "read_file_content"], write: [] },
  docs: { host: "docsmcp.googleapis.com", scope: "documents", read: ["read_doc"], write: ["update_doc"] },
  sheets: { host: "sheetsmcp.googleapis.com", scope: "spreadsheets", read: ["get_spreadsheet", "get_values"], write: ["update_values", "append_values", "update_formulas", "insert_dimension"] },
  gmail: { host: "gmailmcp.googleapis.com", scope: "gmail.readonly", read: ["search_threads", "get_thread", "get_message", "get_draft", "list_drafts", "list_labels"], write: ["create_draft", "update_draft", "send_message", "reply", "forward"] },
} as const;
export type WorkspaceService = keyof typeof workspaceServices;
export const scopeFor = (service: WorkspaceService) => "https://www.googleapis.com/auth/" + workspaceServices[service].scope;
const fileScope = "https://www.googleapis.com/auth/drive.file";
export const gmailComposeScope = "https://www.googleapis.com/auth/gmail.compose";

export function workspaceOAuthConfig() {
  const clientId = process.env.GOOGLE_WORKSPACE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_WORKSPACE_CLIENT_SECRET;
  const base = process.env.BETTER_AUTH_URL;
  if (!clientId || !clientSecret || !base) return null;
  const redirectUri = new URL("/api/agent/workspace/callback", base).href;
  return { client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri };
}

export function workspaceScopes(services: Partial<Record<WorkspaceService, boolean>>) {
  const scopes = ["openid", "email"];
  for (const service of Object.keys(workspaceServices) as WorkspaceService[]) if (services[service]) scopes.push(scopeFor(service));
  if (services.drive) scopes.push(fileScope);
  if (services.gmail) scopes.push(gmailComposeScope);
  return scopes;
}

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});
export async function workspaceToken(params: Record<string, string>, signal: AbortSignal) {
  const oauth = workspaceOAuthConfig();
  if (!oauth) throw new Error("Google Workspace OAuth is not configured");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", body: new URLSearchParams({ ...oauth, ...params }), signal,
  });
  if (!response.ok) throw new Error("Google Workspace authorization failed");
  return tokenSchema.parse(await response.json());
}

export async function saveWorkspaceConnection(user: string, email: string, refreshToken: string, scopes: string[]) {
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO agent_workspace_connections(user_id,email,refresh_ciphertext,scopes)
       VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,
       refresh_ciphertext=excluded.refresh_ciphertext,scopes=excluded.scopes,connected_at=now()`,
      [user, email, encryptAgentCredential(`workspace:${user}`, refreshToken), JSON.stringify(scopes)],
    );
    await tx.query("INSERT INTO audit(id,actor,action,record) VALUES($1,$2,'Connected Google Workspace',$2)", [crypto.randomUUID(), user]);
  });
}

export async function workspaceAccess(user: string, signal: AbortSignal) {
  const { rows: [stored] } = await getPool().query<{ refresh_ciphertext: string; scopes: string[] }>(
    "SELECT refresh_ciphertext,scopes FROM agent_workspace_connections WHERE user_id=$1", [user],
  );
  if (!stored) return null;
  const token = await workspaceToken({ grant_type: "refresh_token", refresh_token: decryptAgentCredential(`workspace:${user}`, stored.refresh_ciphertext) }, signal);
  const scopes = token.scope?.split(" ") ?? stored.scopes;
  return { token: token.access_token, scopes, fileScope };
}
