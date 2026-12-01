import OpenAI from "openai";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/server/auth";
import { getPool } from "@/server/db";
import { notify } from "@/server/activity";
import { AGENT_KEY_PROVIDERS, decryptAgentCredential, encryptAgentCredential, type AgentKeyProvider } from "@/server/agent/credentials";
import { isOwner, requireMember } from "@/server/erp/engine";

/**
 * Agent settings › API keys (CLAUDE.md §7.12), owners only. Keys are encrypted at rest; the browser
 * only ever sees the provider, "…last4" and test results. Every change is audited and every owner
 * is notified. No agent tool can reach this route or the keys.
 */
const headers = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const provider = z.enum(AGENT_KEY_PROVIDERS);
const PROVIDER_NAMES: Record<AgentKeyProvider, string> = { openai: "OpenAI", anthropic: "Anthropic (Claude)" };

async function owner(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return { error: json({ error: "Sign in required" }, 401) };
  const company = await requireMember();
  if (!isOwner(company, user.id)) return { error: json({ error: "Only owners can manage API keys" }, 403) };
  if (req.method !== "GET") {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return { error: json({ error: "Invalid request origin" }, 403) };
  }
  return { user, owners: [company.owner, ...(company.owners ?? [])] };
}

async function record(actor: string, owners: string[], what: string) {
  const pool = getPool();
  await pool.query("INSERT INTO audit(id,actor,action,record,detail) VALUES($1,$2,'Agent API key changed','agent_api_keys',$3)", [crypto.randomUUID(), actor, what]);
  await notify(owners, { kind: "agent-key", title: "Smarty AI API key changed", body: what, link: "/app/agent/settings" });
}

/** A cheap call that proves the key works: list the provider's models. */
async function testKey(p: AgentKeyProvider, key: string): Promise<{ ok: boolean; message: string }> {
  const signal = AbortSignal.timeout(15_000);
  try {
    if (p === "openai") {
      const page = await new OpenAI({ apiKey: key, maxRetries: 0 }).models.list({ signal });
      return { ok: true, message: `Connected · ${page.data.length} models available` };
    }
    if (p === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/models?limit=5", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }, signal });
      return res.ok ? { ok: true, message: "Connected" } : { ok: false, message: res.status === 401 ? "The key was rejected" : `Provider answered ${res.status}` };
    }
    return { ok: false, message: "This provider is not used yet; the key is stored but not tested" };
  } catch (e) {
    const status = (e as { status?: number }).status;
    return { ok: false, message: status === 401 ? "The key was rejected" : "Could not reach the provider" };
  }
}

export async function GET(req: NextRequest) {
  const o = await owner(req);
  if ("error" in o) return o.error;
  const source = req.nextUrl.searchParams.get("models");
  if (source !== null) {
    if (source !== "openai" && source !== "anthropic") return json({ error: "Choose a supported provider" }, 400);
    const { rows: [saved] } = await getPool().query<{ ciphertext: string }>(
      "SELECT ciphertext FROM agent_api_keys WHERE provider=$1 AND active AND last_test_passed AND last_tested_at >= added_at", [source],
    );
    if (!saved) return json({ error: "Save and test the provider key first" }, 400);
    try {
      const apiKey = decryptAgentCredential(source, saved.ciphertext);
      const signal = AbortSignal.timeout(15_000);
      if (source === "openai") {
        const page = await new OpenAI({ apiKey, maxRetries: 0 }).models.list({ signal });
        return json({ models: page.data.map(({ id }) => id).sort() });
      }
      const models: string[] = [];
      const url = new URL("https://api.anthropic.com/v1/models?limit=100");
      while (true) {
        const response = await fetch(url, { headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }, signal });
        if (!response.ok) throw new Error("Provider request failed");
        const page = z.object({ data: z.array(z.object({ id: z.string() })), has_more: z.boolean(), last_id: z.string().nullable() }).parse(await response.json());
        models.push(...page.data.map(({ id }) => id));
        if (!page.has_more) return json({ models });
        if (!page.last_id || page.last_id === url.searchParams.get("after_id")) throw new Error("Invalid model cursor");
        url.searchParams.set("after_id", page.last_id);
      }
    } catch {
      return json({ error: "Could not refresh the provider model list" }, 502);
    }
  }
  const { rows } = await getPool().query<{ provider: AgentKeyProvider; last_four: string; added_by: string; added_at: string; last_tested_at: string | null; last_test_passed: boolean | null }>(
    "SELECT provider,last_four,added_by,added_at,last_tested_at,last_test_passed FROM agent_api_keys WHERE active ORDER BY provider",
  );
  return json({ keys: AGENT_KEY_PROVIDERS.map((p) => ({ provider: p, name: PROVIDER_NAMES[p], ...(rows.find((r) => r.provider === p) ?? {}) })) });
}

/** Save (replace) a key: {provider, key}. The key is tested right away. */
export async function POST(req: NextRequest) {
  const o = await owner(req);
  if ("error" in o) return o.error;
  const body = z.object({ provider, key: z.string().trim().min(10).max(4000) }).safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: "Choose a provider and paste the key" }, 400);
  const { provider: p, key } = body.data;
  const test = await testKey(p, key);
  await getPool().query(
    `INSERT INTO agent_api_keys(provider,ciphertext,last_four,added_by,added_at,last_tested_at,last_test_passed,active)
     VALUES($1,$2,$3,$4,now(),now(),$5,true)
     ON CONFLICT (provider) DO UPDATE SET ciphertext=EXCLUDED.ciphertext,last_four=EXCLUDED.last_four,added_by=EXCLUDED.added_by,
       added_at=EXCLUDED.added_at,last_tested_at=EXCLUDED.last_tested_at,last_test_passed=EXCLUDED.last_test_passed,active=true`,
    [p, encryptAgentCredential(p, key), key.slice(-4), o.user.id, test.ok],
  );
  await record(o.user.id, o.owners, `${PROVIDER_NAMES[p]} key …${key.slice(-4)} saved by ${o.user.name} (${test.ok ? "test passed" : "test failed"})`);
  return json({ ok: true, test });
}

/** Test the saved key again: {provider}. */
export async function PATCH(req: NextRequest) {
  const o = await owner(req);
  if ("error" in o) return o.error;
  const body = z.object({ provider }).safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: "Choose a provider" }, 400);
  const pool = getPool();
  const { rows: [row] } = await pool.query<{ ciphertext: string }>("SELECT ciphertext FROM agent_api_keys WHERE provider=$1 AND active", [body.data.provider]);
  if (!row) return json({ error: "No key saved for this provider" }, 404);
  const test = await testKey(body.data.provider, decryptAgentCredential(body.data.provider, row.ciphertext));
  await pool.query("UPDATE agent_api_keys SET last_tested_at=now(), last_test_passed=$2 WHERE provider=$1", [body.data.provider, test.ok]);
  return json({ ok: true, test });
}

/** Remove a key: {provider}. */
export async function DELETE(req: NextRequest) {
  const o = await owner(req);
  if ("error" in o) return o.error;
  const body = z.object({ provider }).safeParse(await req.json().catch(() => null));
  if (!body.success) return json({ error: "Choose a provider" }, 400);
  const { rowCount } = await getPool().query("DELETE FROM agent_api_keys WHERE provider=$1", [body.data.provider]);
  if (rowCount) await record(o.user.id, o.owners, `${PROVIDER_NAMES[body.data.provider]} key removed by ${o.user.name}`);
  return json({ ok: true });
}
