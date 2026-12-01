import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Queryable } from "../db";
import { fail } from "../erp/money";

const price = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const money = price.min(1);
const id = z.string().trim().min(1).max(160);
const providers = z.enum(["openai", "anthropic"]);

const settingsSchema = z.strictObject({
  enabled: z.boolean().default(false),
  access: z.enum(["owners", "members", "chosen"]).default("owners"),
  chosenUsers: z.array(id).max(1000).default([]),
  allowedModels: z.array(id).max(100).default([])
    .transform((models) => models.filter((model) => !/^(?:groq|openrouter|ai_gateway|confident):/.test(model))),
  temperature: z.number().min(0).max(2).nullable().default(null),
  maxSteps: z.number().int().min(1).max(20).default(5),
  maxOutputTokens: z.number().int().min(100).max(128_000).default(4_000),
  writeAccess: z.enum(["owners", "members"]).default("members"),
  maxWrites: z.number().int().min(0).max(10).default(0),
  extraInstructions: z.string().trim().max(4000).default(""),
  pageContext: z.boolean().default(false),
  toolGroups: z.strictObject({
    read: z.boolean(),
    write: z.boolean(),
    workspace: z.boolean(),
    scheduled: z.boolean(),
  }).default({ read: true, write: false, workspace: false, scheduled: false }),
  scheduledDocId: z.string().regex(/^[A-Za-z0-9_-]{10,160}$/).nullable().default(null),
  scheduledDocOwner: id.nullable().default(null),
  workspaceTools: z.strictObject({ drive: z.boolean(), docs: z.boolean(), sheets: z.boolean(), gmail: z.boolean().default(false) })
    .default({ drive: true, docs: true, sheets: true, gmail: false }),
  guardrails: z.strictObject({
    injectionCheck: z.boolean(),
    injectionModel: id.default("gpt-5.4-mini-2026-03-17"),
    strictness: z.enum(["low", "medium", "high"]),
    mode: z.enum(["block", "warn"]),
    autoPauseAfter: z.number().int().min(1).max(100).nullable(),
  }).default({ injectionCheck: true, injectionModel: "gpt-5.4-mini-2026-03-17", strictness: "medium", mode: "block", autoPauseAfter: null }),
  monthlyBudgetMicroUsd: money.nullable().default(null),
  perUserBudgetMicroUsd: money.nullable().default(null),
  warningThresholds: z.array(z.number().int().min(1).max(100)).min(1).max(10)
    .refine((thresholds) => new Set(thresholds).size === thresholds.length, "Thresholds must be distinct")
    .default([50, 80, 100]),
  budgetMode: z.enum(["hard-stop", "warn"]).default("hard-stop"),
  alertRecipients: z.strictObject({
    allOwners: z.boolean(),
    users: z.array(id).max(100),
    emails: z.array(z.email().max(254)).max(100),
    channels: z.array(z.enum(["in-app", "email"])).max(2),
  }).default({ allOwners: true, users: [], emails: [], channels: ["in-app", "email"] }),
  dataRetentionDays: z.number().int().min(1).max(730).default(90),
});

const modelSchema = z.strictObject({
  provider: providers,
  modelId: z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._:/-]+$/),
  label: z.string().trim().min(1).max(120),
  inputPrice: price,
  cachedInputPrice: price,
  outputPrice: price,
  reasoningPrice: price.nullable(),
  contextWindow: z.number().int().min(1).max(10_000_000),
  enabled: z.boolean(),
  isDefault: z.boolean(),
}).refine((model) => model.enabled || !model.isDefault, "The default model must be enabled");

export const AGENT_SETTINGS_ACTIONS = ["agentSettings", "agentModelSave", "agentIncidentReview", "agentBudgetRaise"] as const;
export type AgentSettingsAction = (typeof AGENT_SETTINGS_ACTIONS)[number];
export type AgentSettings = z.infer<typeof settingsSchema>;

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) return fail(result.error.issues[0].message);
  return result.data;
}

export async function readSettings(tx: Queryable): Promise<AgentSettings> {
  const { rows } = await tx.query<{ data: unknown }>("SELECT data FROM agent_settings WHERE id='company'");
  if (!rows[0]) return fail("The AI Agent database migration is required", 503);
  return settingsSchema.parse(rows[0].data);
}

async function requireReadyModel(tx: Queryable, settings: AgentSettings) {
  const { rows: [model] } = await tx.query<{ id: string }>(`
    SELECT m.id FROM agent_models m
    JOIN agent_api_keys k ON k.provider=m.provider
      AND k.active AND k.last_test_passed AND k.last_tested_at >= k.added_at
    WHERE m.is_default AND m.enabled
  `);
  if (!model || (settings.allowedModels.length && !settings.allowedModels.includes(model.id))) {
    fail("A working API key for the allowed default model is required");
  }
}

async function audit(tx: Queryable, actor: string, action: string, record: string, detail = "") {
  await tx.query("INSERT INTO audit(id,actor,action,record,detail) VALUES($1,$2,$3,$4,$5)", [randomUUID(), actor, action, record, detail]);
}

async function writeSettings(tx: Queryable, settings: AgentSettings) {
  await tx.query("UPDATE agent_settings SET data=$1 WHERE id='company'", [JSON.stringify(settings)]);
}

/** Called by the ERP action dispatcher after checking owner access, within its transaction. */
export async function applyAgentSettingsAction(tx: Queryable, actor: string, action: AgentSettingsAction, body: Record<string, unknown>) {
  switch (action) {
    case "agentSettings": {
      const current = await readSettings(tx);
      if (body.settings === undefined) {
        const { rows: models } = await tx.query(
          "SELECT id,provider,model_id,label,input_price,cached_input_price,output_price,reasoning_price,context_window,enabled,is_default FROM agent_models ORDER BY provider,label",
        );
        return { ok: true, settings: current, models };
      }
      const parsed = parse(settingsSchema.partial(), body.settings);
      // Zod applies defaults even inside optional properties. Keep only the supplied fields.
      const patch = Object.fromEntries(Object.entries(parsed).filter(([key]) => Object.hasOwn(body.settings as object, key)));
      delete patch.scheduledDocOwner;
      if ("scheduledDocId" in patch) patch.scheduledDocOwner = patch.scheduledDocId ? actor : null;
      const settings = parse(settingsSchema, { ...current, ...patch });
      if (patch.guardrails && settings.guardrails.injectionCheck) {
        const { rowCount } = await tx.query("SELECT id FROM agent_models WHERE provider='openai' AND model_id=$1", [settings.guardrails.injectionModel]);
        if (!rowCount) fail("Choose a configured OpenAI screening model");
      }
      if (settings.enabled) {
        if (!settings.monthlyBudgetMicroUsd) fail("Set a monthly company budget before enabling the agent");
        await requireReadyModel(tx, settings);
      }
      await writeSettings(tx, settings);
      const fields = Object.keys(patch).filter((key) => {
        const field = key as keyof AgentSettings;
        return JSON.stringify(settings[field]) !== JSON.stringify(current[field]);
      });
      if (fields.length) await audit(tx, actor, "Agent settings changed", "agent_settings", fields.join(", "));
      return { ok: true, settings };
    }

    case "agentModelSave": {
      const model = parse(modelSchema, body.model);
      const modelKey = `${model.provider}:${model.modelId}`;
      if (model.enabled) {
        const { rowCount } = await tx.query(
          "SELECT provider FROM agent_api_keys WHERE provider=$1 AND active AND last_test_passed AND last_tested_at >= added_at", [model.provider],
        );
        if (!rowCount) fail("Save and test the provider API key before enabling this model");
      }
      if (model.isDefault) {
        await tx.query("UPDATE agent_models SET is_default=false WHERE is_default AND id<>$1", [modelKey]);
      }
      await tx.query(`
        INSERT INTO agent_models (id,provider,model_id,label,input_price,cached_input_price,output_price,reasoning_price,context_window,enabled,is_default)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (id) DO UPDATE SET label=EXCLUDED.label,input_price=EXCLUDED.input_price,
          cached_input_price=EXCLUDED.cached_input_price,output_price=EXCLUDED.output_price,
          reasoning_price=EXCLUDED.reasoning_price,context_window=EXCLUDED.context_window,
          enabled=EXCLUDED.enabled,is_default=EXCLUDED.is_default
      `, [
        modelKey, model.provider, model.modelId, model.label, model.inputPrice, model.cachedInputPrice,
        model.outputPrice, model.reasoningPrice, model.contextWindow, model.enabled, model.isDefault,
      ]);
      const settings = await readSettings(tx);
      if (settings.enabled) await requireReadyModel(tx, settings);
      await audit(tx, actor, "Agent model saved", modelKey);
      return { ok: true, id: modelKey };
    }

    case "agentIncidentReview": {
      const incident = parse(id, body.id);
      const { rowCount } = await tx.query(
        "UPDATE agent_incidents SET reviewed_by=$1, reviewed_at=now() WHERE id=$2 AND reviewed_at IS NULL",
        [actor, incident],
      );
      if (!rowCount) fail("Unreviewed agent incident not found", 404);
      await audit(tx, actor, "Agent incident reviewed", incident);
      return { ok: true };
    }

    case "agentBudgetRaise": {
      const monthlyBudgetMicroUsd = parse(money, body.monthlyBudgetMicroUsd);
      const settings = await readSettings(tx);
      const previous = settings.monthlyBudgetMicroUsd ?? 0;
      if (monthlyBudgetMicroUsd <= previous) fail("Enter a budget higher than the current budget");
      await writeSettings(tx, { ...settings, monthlyBudgetMicroUsd });
      await audit(tx, actor, "Agent budget raised", "agent_settings", JSON.stringify({ previous, monthlyBudgetMicroUsd }));
      return { ok: true, monthlyBudgetMicroUsd };
    }
  }
}
