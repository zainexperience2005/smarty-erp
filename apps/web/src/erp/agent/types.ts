import type { UIMessage } from "ai";

/** What the server attaches to each answer (CLAUDE.md §7.5 per-run footer). */
export type AgentMessageMetadata = { model?: string; inputTokens?: number; outputTokens?: number; costMicroUsd?: string; ms?: number };
export type AgentUIMessage = UIMessage<AgentMessageMetadata>;
