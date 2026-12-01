import "server-only";
import type { Queryable } from "../db";
import type { AgentSettings } from "./settings";
import { envKeyFor, isAgentProvider } from "./models";

/** Reasoning effort a user can pick in the chat (sent as OpenAI reasoningEffort / Anthropic effort). */
export const AGENT_EFFORTS = ["low", "medium", "high"] as const;
export type AgentEffort = (typeof AGENT_EFFORTS)[number];

export type ChoosableModel = { id: string; label: string; provider: string; isDefault: boolean };

/**
 * Models the chat may use: switched on, allowed in Agent settings, from a provider whose saved key
 * passed its test (or, with no saved key, a local env key). The chat picker and /api/agent use this.
 */
export async function choosableModels(db: Queryable, settings: AgentSettings): Promise<ChoosableModel[]> {
  const { rows } = await db.query<{ id: string; label: string; provider: string; is_default: boolean; has_key: boolean; key_verified: boolean | null }>(
    `SELECT m.id, m.label, m.provider, m.is_default, k.ciphertext IS NOT NULL AS has_key,
       k.last_test_passed AND k.last_tested_at >= k.added_at AS key_verified
     FROM agent_models m LEFT JOIN agent_api_keys k ON k.provider=m.provider AND k.active
     WHERE m.enabled AND m.provider IN ('openai','anthropic')
     ORDER BY m.is_default DESC, m.provider, m.label`,
  );
  return rows
    .filter((m) => isAgentProvider(m.provider) && (m.has_key ? m.key_verified === true : !!envKeyFor(m.provider)))
    .filter((m) => !settings.allowedModels.length || settings.allowedModels.includes(m.id))
    .map((m) => ({ id: m.id, label: m.label, provider: m.provider, isDefault: m.is_default }));
}
