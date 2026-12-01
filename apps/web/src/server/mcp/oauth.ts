import "server-only";
import crypto from "node:crypto";
import { getPool, runInCompany } from "../db";
import { isBlocked } from "./policy";

/**
 * A small OAuth 2.1 authorization server for the MCP connector (/api/mcp), as the MCP
 * authorization spec expects: dynamic client registration, authorization code + PKCE (S256),
 * refresh tokens. Users approve the connector after signing in to Smarty ERP with Google, so only
 * people who were added to the ERP can connect. Tokens are random and stored only as hashes.
 */

const ACCESS_TTL = 8 * 3600; // seconds
const REFRESH_TTL = 60 * 24 * 3600;
const CODE_TTL = 10 * 60;

const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const random = (prefix: string) => prefix + crypto.randomBytes(32).toString("base64url");

let ready: Promise<void> | null = null;
function ensureTables() {
  ready ??= runInCompany({}, async () => {
    const pool = getPool();
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_oauth_clients (
      id text PRIMARY KEY, name text NOT NULL, redirect_uris jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_oauth_codes (
      code_hash text PRIMARY KEY, client_id text NOT NULL, user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
      redirect_uri text NOT NULL, challenge text NOT NULL, scope text NOT NULL DEFAULT '', resource text,
      expires_at timestamptz NOT NULL, used boolean NOT NULL DEFAULT false)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_oauth_tokens (
      token_hash text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('access','refresh')), client_id text NOT NULL,
      user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE, scope text NOT NULL DEFAULT '',
      expires_at timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now())`);
  }).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export class OAuthError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export type OAuthClient = { id: string; name: string; redirectUris: string[] };

const validRedirect = (u: string) => {
  try {
    const url = new URL(u);
    // https anywhere; http only for loopback (desktop clients); custom schemes for native apps.
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return !["javascript:", "data:", "file:", "vbscript:"].includes(url.protocol);
  } catch {
    return false;
  }
};

/** RFC 7591 dynamic client registration (public clients, PKCE required). */
export async function registerClient(body: Record<string, unknown>): Promise<OAuthClient> {
  await ensureTables();
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 10 || !uris.every(validRedirect)) throw new OAuthError("invalid_redirect_uri", "redirect_uris must be https (or loopback) URLs");
  const name = String(body.client_name ?? "MCP client").slice(0, 100);
  const id = "smarty_" + crypto.randomBytes(16).toString("hex");
  await runInCompany({}, () => getPool().query("INSERT INTO public.smarty_oauth_clients(id,name,redirect_uris) VALUES($1,$2,$3)", [id, name, JSON.stringify(uris)]));
  return { id, name, redirectUris: uris };
}

export async function getClient(id: string): Promise<OAuthClient | null> {
  await ensureTables();
  const { rows } = await runInCompany({}, () =>
    getPool().query<{ id: string; name: string; redirect_uris: string[] }>("SELECT id,name,redirect_uris FROM public.smarty_oauth_clients WHERE id=$1", [id]),
  );
  return rows[0] ? { id: rows[0].id, name: rows[0].name, redirectUris: rows[0].redirect_uris } : null;
}

export type AuthorizeRequest = { clientId: string; redirectUri: string; challenge: string; state: string; scope: string; resource: string };

/** Checks an /authorize request. Errors before the redirect URI is trusted are shown, not redirected. */
export async function checkAuthorize(p: URLSearchParams): Promise<{ req: AuthorizeRequest; client: OAuthClient }> {
  const client = await getClient(p.get("client_id") ?? "");
  if (!client) throw new OAuthError("invalid_client", "Unknown client. Remove the connector and add it again.");
  const redirectUri = p.get("redirect_uri") ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : "");
  if (!client.redirectUris.includes(redirectUri)) throw new OAuthError("invalid_request", "This redirect address is not registered for the client.");
  if (p.get("response_type") !== "code") throw new OAuthError("unsupported_response_type", "Only response_type=code is supported.");
  const challenge = p.get("code_challenge") ?? "";
  if (!challenge || (p.get("code_challenge_method") ?? "S256") !== "S256") throw new OAuthError("invalid_request", "PKCE with S256 is required.");
  return { client, req: { clientId: client.id, redirectUri, challenge, state: p.get("state") ?? "", scope: p.get("scope") ?? "", resource: p.get("resource") ?? "" } };
}

/** Signed form token so the consent POST cannot be forged by another site. */
export function consentToken(userId: string, req: AuthorizeRequest) {
  return crypto
    .createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "")
    .update(["consent", userId, req.clientId, req.redirectUri, req.challenge, req.state].join("\n"))
    .digest("base64url");
}

export async function issueCode(userId: string, req: AuthorizeRequest) {
  await ensureTables();
  if (await isBlocked(userId)) throw new OAuthError("access_denied", "The CEO has turned off the Smarty ERP connector for your account", 403);
  const code = random("smc_");
  await runInCompany({}, () =>
    getPool().query(
      "INSERT INTO public.smarty_oauth_codes(code_hash,client_id,user_id,redirect_uri,challenge,scope,resource,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7, now() + make_interval(secs => $8))",
      [sha(code), req.clientId, userId, req.redirectUri, req.challenge, req.scope, req.resource || null, CODE_TTL],
    ),
  );
  return code;
}

async function issueTokens(clientId: string, userId: string, scope: string) {
  if (await isBlocked(userId)) throw new OAuthError("access_denied", "The CEO has turned off the Smarty ERP connector for your account", 403);
  const access = random("sma_");
  const refresh = random("smr_");
  await runInCompany({}, async () => {
    const pool = getPool();
    await pool.query("INSERT INTO public.smarty_oauth_tokens(token_hash,kind,client_id,user_id,scope,expires_at) VALUES($1,'access',$2,$3,$4, now() + make_interval(secs => $5))", [sha(access), clientId, userId, scope, ACCESS_TTL]);
    await pool.query("INSERT INTO public.smarty_oauth_tokens(token_hash,kind,client_id,user_id,scope,expires_at) VALUES($1,'refresh',$2,$3,$4, now() + make_interval(secs => $5))", [sha(refresh), clientId, userId, scope, REFRESH_TTL]);
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL, refresh_token: refresh, ...(scope ? { scope } : {}) };
}

/** POST /token: authorization_code (with PKCE) or refresh_token (rotated). */
export async function exchange(p: URLSearchParams) {
  await ensureTables();
  const grant = p.get("grant_type");
  const clientId = p.get("client_id") ?? "";
  if (grant === "authorization_code") {
    const code = p.get("code") ?? "";
    const verifier = p.get("code_verifier") ?? "";
    const row = await runInCompany({}, async () => {
      const { rows } = await getPool().query<{ client_id: string; user_id: string; redirect_uri: string; challenge: string; scope: string; expired: boolean; used: boolean }>(
        "UPDATE public.smarty_oauth_codes SET used=true WHERE code_hash=$1 RETURNING client_id,user_id,redirect_uri,challenge,scope,(expires_at < now()) AS expired,(SELECT used FROM public.smarty_oauth_codes c2 WHERE c2.code_hash=$1) AS used",
        [sha(code)],
      );
      return rows[0];
    });
    if (!row || row.expired) throw new OAuthError("invalid_grant", "The code is invalid or expired");
    if (clientId && clientId !== row.client_id) throw new OAuthError("invalid_grant", "The code was issued to another client");
    if ((p.get("redirect_uri") ?? row.redirect_uri) !== row.redirect_uri) throw new OAuthError("invalid_grant", "redirect_uri does not match");
    const computed = crypto.createHash("sha256").update(verifier).digest("base64url");
    if (!verifier || computed !== row.challenge) throw new OAuthError("invalid_grant", "PKCE verification failed");
    // A code works once: delete it so a replay fails.
    await runInCompany({}, () => getPool().query("DELETE FROM public.smarty_oauth_codes WHERE code_hash=$1", [sha(code)]));
    return issueTokens(row.client_id, row.user_id, row.scope);
  }
  if (grant === "refresh_token") {
    const token = p.get("refresh_token") ?? "";
    const row = await runInCompany({}, async () => {
      const { rows } = await getPool().query<{ client_id: string; user_id: string; scope: string }>(
        "UPDATE public.smarty_oauth_tokens SET revoked=true WHERE token_hash=$1 AND kind='refresh' AND NOT revoked AND expires_at > now() RETURNING client_id,user_id,scope",
        [sha(token)],
      );
      return rows[0];
    });
    if (!row) throw new OAuthError("invalid_grant", "The refresh token is invalid or expired");
    if (clientId && clientId !== row.client_id) throw new OAuthError("invalid_grant", "The token was issued to another client");
    return issueTokens(row.client_id, row.user_id, row.scope);
  }
  throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token");
}

/** The user and client an access token belongs to (null when missing, expired or revoked). */
export async function verifyAccessToken(token: string): Promise<{ userId: string; clientId: string; clientName: string } | null> {
  if (!token.startsWith("sma_")) return null;
  await ensureTables();
  const { rows } = await runInCompany({}, () =>
    getPool().query<{ user_id: string; client_id: string; name: string | null }>(
      "SELECT t.user_id, t.client_id, c.name FROM public.smarty_oauth_tokens t LEFT JOIN public.smarty_oauth_clients c ON c.id=t.client_id WHERE t.token_hash=$1 AND t.kind='access' AND NOT t.revoked AND t.expires_at > now()",
      [sha(token)],
    ),
  );
  return rows[0] ? { userId: rows[0].user_id, clientId: rows[0].client_id, clientName: rows[0].name ?? "MCP client" } : null;
}
