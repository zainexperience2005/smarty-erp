import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import type { Experimental_ExtractionModel, LanguageModel, ToolLoopAgentSettings } from "ai";

type ProviderOptions = NonNullable<ToolLoopAgentSettings["providerOptions"]>;

/**
 * Model registry (CLAUDE.md §7.2). Which models exist, their prices and the default live in
 * `agent_models`; this only turns a row's provider + model ID + the provider key from Agent
 * settings › API keys into AI SDK models. One provider instance per request, so keys never leak
 * across users or runs.
 */
export const AGENT_PROVIDERS = ["openai", "anthropic"] as const;
export type AgentProvider = (typeof AGENT_PROVIDERS)[number];
export const isAgentProvider = (p: string): p is AgentProvider => (AGENT_PROVIDERS as readonly string[]).includes(p);

export type AgentModels = { provider: AgentProvider; chat: LanguageModel; extraction: Experimental_ExtractionModel; providerOptions: ProviderOptions };

/** `effort`: how hard the model reasons before answering (the chat's Effort picker); default medium. */
export function agentModels(provider: AgentProvider, modelId: string, apiKey: string, effort: "low" | "medium" | "high" = "medium"): AgentModels {
  if (provider === "anthropic") {
    const anthropic = createAnthropic({ apiKey });
    return { provider, chat: anthropic.languageModel(modelId), extraction: anthropic.extractionModel(modelId), providerOptions: { anthropic: { effort } } };
  }
  const openai = createOpenAI({ apiKey });
  return {
    provider,
    chat: openai.responses(modelId),
    extraction: openai.extractionModel(modelId),
    // No server-side storage of conversations; reasoning is carried encrypted between steps.
    providerOptions: { openai: { store: false, include: ["reasoning.encrypted_content"], reasoningEffort: effort } },
  };
}

/** The env var used when no key is saved in Agent settings (local development only). */
export const envKeyFor = (provider: AgentProvider) => (provider === "anthropic" ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY);
