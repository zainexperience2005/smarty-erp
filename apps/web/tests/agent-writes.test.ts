import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ModelMessage, UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { ErpData } from "../src/erp/lib/types";
import { createReadOnlyAgent } from "../src/server/agent/agent";
import { applyApprovalDecisions, openApprovals } from "../src/server/agent/approvals";
import type { AgentModels } from "../src/server/agent/models";

/**
 * Phase 10.5: write tools only run after an approval the server signed, as the user, once, and
 * every write is audited. Mock models only; no API key or database.
 */
const usage = { inputTokens: { total: 5, noCache: 5, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 5, text: 5, reasoning: undefined } };
const books = { accounts: [], parties: [], documents: [], statements: [], matches: [], ledger: [] } as unknown as ErpData;

function scriptedModel(steps: ("call" | "text")[]) {
  let n = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => {
      const step = steps[Math.min(n++, steps.length - 1)];
      return step === "call"
        ? { content: [{ type: "tool-call", toolCallId: "call-1", toolName: "create_contact", input: JSON.stringify({ type: "Supplier", name: "Acme Studio" }) }], finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] }
        : { content: [{ type: "text", text: "Done." }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
    },
  });
}

function setup(steps: ("call" | "text")[], isOwner = false) {
  const act = vi.fn(async () => ({ ok: true }));
  const tools: { name: string; ok: boolean }[] = [];
  const models = { provider: "openai", chat: scriptedModel(steps), extraction: {} as AgentModels["extraction"], providerOptions: {} } as AgentModels;
  const agent = createReadOnlyAgent({
    models, books, maxSteps: 4, maxOutputTokens: 500, extraInstructions: "", onTool: (name, ok) => tools.push({ name, ok }),
    writes: { isOwner, act, writesLeft: { n: 2 } },
  });
  return { agent, act, tools };
}

beforeEach(() => {
  process.env.TOOL_APPROVAL_SECRET = "test-secret-test-secret-test-secret-123";
});
afterEach(() => {
  delete process.env.TOOL_APPROVAL_SECRET;
});

it("offers write tools only with the approval secret, and never runs one without approval", async () => {
  delete process.env.TOOL_APPROVAL_SECRET;
  expect(Object.keys(setup(["text"]).agent.tools)).not.toContain("create_contact");
  process.env.TOOL_APPROVAL_SECRET = "test-secret-test-secret-test-secret-123";

  const { agent, act } = setup(["call", "text"]);
  expect(Object.keys(agent.tools)).toContain("create_contact");
  const first = await agent.generate({ prompt: "Add supplier Acme Studio" });
  const request = first.content.find((p) => p.type === "tool-approval-request");
  expect(request).toBeDefined();
  expect(act).not.toHaveBeenCalled();
});

async function firstTurn() {
  const ctx = setup(["call", "text"]);
  const messages: ModelMessage[] = [{ role: "user", content: "Add supplier Acme Studio" }];
  const first = await ctx.agent.generate({ messages });
  messages.push(...first.response.messages);
  const request = first.content.find((p) => p.type === "tool-approval-request") as { approvalId: string };
  return { ...ctx, messages, approvalId: request.approvalId };
}

it("passes the approved tool call identity to the engine adapter", async () => {
  const { agent, act, tools, messages, approvalId } = await firstTurn();
  messages.push({ role: "tool", content: [{ type: "tool-approval-response", approvalId, approved: true }] });
  await agent.generate({ messages });
  expect(act).toHaveBeenCalledTimes(1);
  expect(act).toHaveBeenCalledWith({ action: "party", type: "Supplier", name: "Acme Studio", email: "" }, { id: "call-1", name: "create_contact" });
  expect(tools).toContainEqual({ name: "create_contact", ok: true });
});

it("does not run a denied write", async () => {
  const { agent, act, messages, approvalId } = await firstTurn();
  messages.push({ role: "tool", content: [{ type: "tool-approval-response", approvalId, approved: false }] });
  await agent.generate({ messages });
  expect(act).not.toHaveBeenCalled();
});

it("rejects an approval whose tool input was changed after signing", async () => {
  const { agent, act, messages, approvalId } = await firstTurn();
  const tampered = JSON.parse(JSON.stringify(messages).replaceAll("Acme Studio", "Evil Corp")) as ModelMessage[];
  tampered.push({ role: "tool", content: [{ type: "tool-approval-response", approvalId, approved: true }] });
  await agent.generate({ messages: tampered }).catch(() => undefined);
  expect(act).not.toHaveBeenCalled();
});

it("takes only the decision from the browser, never a changed input", () => {
  const stored = {
    id: "msg-1",
    role: "assistant",
    parts: [
      { type: "text", text: "I will add the supplier." },
      { type: "tool-create_contact", toolCallId: "call-1", state: "approval-requested", input: { type: "Supplier", name: "Acme Studio" }, approval: { id: "ap-1", signature: "sig" } },
    ],
  } as unknown as UIMessage;
  expect(openApprovals(stored)).toBe(1);
  const sent = {
    parts: [
      { type: "tool-create_contact", toolCallId: "call-1", state: "approval-responded", input: { type: "Supplier", name: "Evil Corp" }, approval: { id: "ap-1", approved: true, signature: "forged" } },
    ],
  };
  const merged = applyApprovalDecisions(stored, sent)!;
  expect(merged).toMatchObject({ approved: 1, denied: 0 });
  expect(merged.message.parts[1]).toMatchObject({ state: "approval-responded", input: { name: "Acme Studio" }, approval: { id: "ap-1", approved: true, signature: "sig" } });
  // A different approval id, or no decision at all, changes nothing.
  expect(applyApprovalDecisions(stored, { parts: [{ ...sent.parts[0], approval: { id: "other", approved: true } }] })).toBeNull();
  expect(applyApprovalDecisions(stored, { parts: [] })).toBeNull();
});

it("stops after the per-run write limit", async () => {
  const act = vi.fn(async () => ({ ok: true }));
  const { writeTools } = await import("../src/server/agent/write-tools");
  const tools = writeTools({ books, isOwner: false, act, writesLeft: { n: 1 }, onTool: () => {} });
  const opts = { toolCallId: "x", messages: [], context: {} };
  expect(await tools.set_exchange_rate.execute!({ currency: "USD", date: "2026-11-27", rate: "280", reason: "bank rate" }, opts)).toMatchObject({ error: "Only an owner can do this." });
  expect(await tools.create_contact.execute!({ type: "Supplier", name: "One" }, opts)).toMatchObject({ ok: true });
  expect(await tools.create_contact.execute!({ type: "Supplier", name: "Two" }, opts)).toMatchObject({ error: expect.stringContaining("limit") });
  expect(act).toHaveBeenCalledTimes(1);
});
