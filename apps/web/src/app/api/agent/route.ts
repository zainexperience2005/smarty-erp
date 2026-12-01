import { connectWorkspaceTools } from "@/server/agent/workspace-tools";
import { findErpRecordsTool } from "@/server/agent/record-lookup";
import { ROUTES } from "@/erp/shell/routes";
import { createHash } from "node:crypto";
import OpenAI from "openai";
import { createOpenAI } from "@ai-sdk/openai";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/server/auth";
import { loadErpData } from "@/server/assistant/data";
import { getPool } from "@/server/db";
import { createReadOnlyAgent } from "@/server/agent/agent";
import { budgetAlerts, hardBudgetExceeded } from "@/server/agent/budget";
import { tokenCostMicroUsd } from "@/server/agent/cost";
import { decryptAgentCredential } from "@/server/agent/credentials";
import { readSettings } from "@/server/agent/settings";
import { agentModels, envKeyFor, isAgentProvider } from "@/server/agent/models";
import { AGENT_EFFORTS } from "@/server/agent/model-choice";
import { readScreenedAttachment } from "@/server/agent/attachment-screening";
import { ensureThread, isThreadId, loadThread, messageText, saveThread } from "@/server/agent/threads";
import { convertToModelMessages, createIdGenerator, createUIMessageStreamResponse, validateUIMessages, type ToolSet, type UIMessage } from "ai";
import type { AgentUIMessage } from "@/erp/agent/types";
import { isOwner, requireMember, runAction, ValidationError } from "@/server/erp/engine";
import { applyApprovalDecisions, openApprovals } from "@/server/agent/approvals";
import { checkInjection, containsSecret, holdForOutputCheck, MAX_QUESTION_CHARS, moderationIncident, openIncidents, recordIncident } from "@/server/agent/guardrails";

const BLOCKED = "Smarty AI couldn’t process this request.";

export const maxDuration = 60;
/**
 * The chat sends only its newest message plus the conversation id; the server owns the history.
 * A user message asks something new. An assistant message is an approval continuation: it must
 * be the stored last answer, and only the user's approve / deny decisions are taken from it.
 */
const inputSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  folderId: z.string().refine(isThreadId).optional(),
  page: z.string().max(120).optional(),
  /** The chat's model picker (an agent_models id); empty = the default model. */
  model: z.string().min(1).max(200).optional(),
  /** The chat's effort picker. */
  effort: z.enum(AGENT_EFFORTS).optional(),
  message: z.object({ id: z.string().min(1).max(100), role: z.enum(["user", "assistant"]), parts: z.array(z.record(z.string(), z.unknown())).min(1).max(60) }).passthrough(),
});

type Model = {
  id: string;
  provider: string;
  model_id: string;
  input_price: number;
  cached_input_price: number;
  output_price: number;
  reasoning_price: number | null;
  ciphertext: string | null;
  key_verified: boolean | null;
};

const jsonError = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  let closeWorkspace: (() => Promise<void>) | undefined;
  // Once the question is saved, a failed or blocked run leaves a short note in the conversation, so
  // reopening it shows what happened instead of an empty thread.
  let noteFailure: ((text: string) => Promise<void>) | undefined;
  const fail = async (error: string, status: number) => {
    await noteFailure?.(error).catch((e) => console.error("[agent] failure note not saved", e instanceof Error ? e.message : e));
    return jsonError(error, status);
  };
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return jsonError("Sign in required", 401);
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return jsonError("Invalid request origin", 403);
    const input = inputSchema.safeParse(await req.json().catch(() => null));
    if (!input.success) return jsonError("Invalid message", 400);
    const newMessage = input.data.message as unknown as UIMessage;
    const continuing = newMessage.role === "assistant";
    if (!continuing && newMessage.parts.some((part) => part.type !== "text" || typeof part.text !== "string"))
      return jsonError("Only text messages are supported", 400);
    const question = continuing ? "" : messageText(newMessage);
    if (!continuing && (!question || question.length > MAX_QUESTION_CHARS)) return jsonError("Enter a question of up to 8,000 characters", 400);

    const pool = getPool();
    const [settings, company] = await Promise.all([readSettings(pool), requireMember()]);
    if (!settings.enabled) return jsonError("The Smarty AI Agent is disabled", 403);
    if (!isOwner(company, user.id) && settings.access !== "members" &&
        !(settings.access === "chosen" && settings.chosenUsers.includes(user.id)))
      return jsonError("You do not have access to the Smarty AI Agent", 403);
    if (!settings.monthlyBudgetMicroUsd) return jsonError("Set a monthly budget to use the AI Agent", 503);

    const { rows: [model] } = await pool.query<Model>(
      `SELECT m.id,m.provider,m.model_id,m.input_price,m.cached_input_price,m.output_price,m.reasoning_price,k.ciphertext,
         k.last_test_passed AND k.last_tested_at >= k.added_at AS key_verified
       FROM agent_models m
       LEFT JOIN agent_api_keys k ON k.provider=m.provider AND k.active
       WHERE m.enabled AND m.provider IN ('openai','anthropic') AND (m.id=$1 OR ($1::text IS NULL AND m.is_default))`,
      [input.data.model ?? null],
    );
    if (input.data.model && (!model || (settings.allowedModels.length && !settings.allowedModels.includes(model.id))))
      return jsonError("That model is not available any more. Choose another model below the message box.", 400);
    if (!model || !isAgentProvider(model.provider) || (settings.allowedModels.length && !settings.allowedModels.includes(model.id)))
      return jsonError("Choose an enabled default model in Agent settings", 503);
    const provider = model.provider;
    const providerName = provider === "anthropic" ? "Anthropic" : "OpenAI";
    if (model.ciphertext && !model.key_verified) return jsonError(`Test the saved ${providerName} API key before using the AI Agent`, 503);
    // Input moderation (§7.6) always uses the OpenAI key, whichever provider answers.
    const { rows: [moderationKey] } = await pool.query<{ ciphertext: string; key_verified: boolean }>(
      "SELECT ciphertext, last_test_passed AND last_tested_at >= added_at AS key_verified FROM agent_api_keys WHERE provider='openai' AND active",
    );
    if (moderationKey && !moderationKey.key_verified) return jsonError("Test the saved OpenAI API key before using the AI Agent", 503);

    // The conversation: created on its first message; someone else's id is treated as not found.
    const threadId = input.data.id;
    let history: UIMessage[];
    const approvedCalls = new Map<string, string>();
    let decisions = { approved: 0, denied: 0 };
    if (continuing) {
      const stored = await loadThread(user.id, threadId);
      const last = stored?.at(-1);
      if (!stored || !last || last.role !== "assistant" || last.id !== newMessage.id) return jsonError("Conversation not found", 404);
      const merged = applyApprovalDecisions(last, newMessage);
      if (!merged) return jsonError("Answer the approval request first", 400);
      decisions = merged;
      for (const part of merged.message.parts) {
        if ("toolCallId" in part && part.state === "approval-responded" && part.approval.approved)
          approvedCalls.set(part.toolCallId, part.type);
      }
      history = [...stored.slice(0, -1), merged.message];
    } else {
      if (!(await ensureThread(user.id, threadId, question, model.id, input.data.folderId)))
        return jsonError(input.data.folderId ? "Conversation or folder not found" : "Conversation not found", 404);
      const stored = (await loadThread(user.id, threadId)) ?? [];
      if (openApprovals(stored.at(-1))) return jsonError("Answer the pending approval requests first", 409);
      if (stored.some((message) => message.id === newMessage.id)) return jsonError("This message was already sent", 409);
      history = [...stored, { id: newMessage.id, role: "user", parts: [{ type: "text", text: question }] }];
      // Save the question now: the answer is added when the run finishes.
      await saveThread(user.id, threadId, history);
    }
    noteFailure = async (text) => {
      const notes = [...history, { id: `msg-note-${crypto.randomUUID()}`, role: "assistant" as const, parts: [{ type: "text" as const, text }] }];
      await saveThread(user.id, threadId, notes);
      noteFailure = undefined;
    };

    const run = crypto.randomUUID();
    const started = Date.now();
    const { rows: [spend] } = await pool.query<{ company: string; member: string }>(
      `SELECT COALESCE(sum(cost_micro_usd),0)::text AS company,
         COALESCE(sum(cost_micro_usd) FILTER (WHERE user_id=$1),0)::text AS member
       FROM agent_runs WHERE created >= date_trunc('month', now(), 'Asia/Karachi')`,
      [user.id],
    );
    const maxOutputCost = tokenCostMicroUsd(
      { input: 0, cachedInput: 0, output: settings.maxOutputTokens, reasoning: 0 },
      { input: 0, cachedInput: 0, output: Math.max(model.output_price, model.reasoning_price ?? 0) },
    ) * BigInt(settings.maxSteps);
    const overBudget = hardBudgetExceeded(settings, spend, maxOutputCost);
    await pool.query(
      "INSERT INTO agent_runs(id,thread,user_id,model,provider,status,approvals_asked,approvals_granted) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [run, threadId, user.id, model.id, provider, overBudget ? "over-budget" : "error", decisions.approved + decisions.denied, decisions.approved],
    );
    if (overBudget) return await fail("This run would exceed the AI Agent budget. Try again next month or ask an owner to raise the limit.", 429);

    const apiKey = model.ciphertext ? decryptAgentCredential(provider, model.ciphertext) : envKeyFor(provider);
    if (!apiKey) return await fail(`Configure an ${providerName} API key to use the AI Agent`, 503);
    const openaiKey = moderationKey ? decryptAgentCredential("openai", moderationKey.ciphertext) : process.env.OPENAI_API_KEY;
    if (!openaiKey) return await fail("Input checks need an OpenAI API key in Agent settings", 503);
    // The run is consumed to the end even if the browser goes away, so it is always saved.
    const signal = AbortSignal.timeout(55_000);
    const moderationClient = new OpenAI({ apiKey: openaiKey, maxRetries: 0 });
    const guardrailFlags = new Set<string>();
    const usage = { input: 0, output: 0, cachedInput: 0, reasoning: 0 };
    let screeningCost = 0n;
    const owners = [...new Set([company.owner, ...(company.owners ?? [])])];
    const report = async (flag: string, issue: ReturnType<typeof moderationIncident>, action: "blocked" | "warned", excerpt: string) => {
      guardrailFlags.add(flag);
      const { allOwners, users, emails, channels } = settings.alertRecipients;
      const recipients = [...new Set([...(allOwners ? owners : []), ...users])];
      await recordIncident({ run, user, recipients, emails, channels, ...issue, action, excerpt });
    };
    if (settings.guardrails.autoPauseAfter !== null && await openIncidents(user.id) >= settings.guardrails.autoPauseAfter) {
      await pool.query("UPDATE agent_runs SET status='blocked',guardrail_flags='[\"auto-pause\"]',latency_ms=$2 WHERE id=$1", [run, Date.now() - started]);
      return await fail("Smarty AI access is paused pending owner review.", 403);
    }
    const moderate = async (input: OpenAI.ModerationCreateParams["input"]) =>
      (await moderationClient.moderations.create({ model: "omni-moderation-latest", input }, { signal })).results.find((entry) => entry.flagged);

    if (!continuing) {
      if (containsSecret(question)) {
        await report("input-secret", { category: "data-exfiltration", severity: "high" }, "blocked", question);
        await pool.query("UPDATE agent_runs SET status='blocked',guardrail_flags=$2,latency_ms=$3 WHERE id=$1", [run, JSON.stringify([...guardrailFlags]), Date.now() - started]);
        return await fail(BLOCKED, 422);
      }
      const flagged = await moderate(question);
      if (flagged) {
        const issue = moderationIncident(Object.fromEntries(Object.entries(flagged.categories)));
        await report("input-moderation", issue, "blocked", question);
        await pool.query("UPDATE agent_runs SET status='blocked',guardrail_flags=$2,latency_ms=$3 WHERE id=$1", [run, JSON.stringify([...guardrailFlags]), Date.now() - started]);
        return await fail(BLOCKED, 422);
      }
      if (settings.guardrails.injectionCheck) {
        const { rows: [price] } = await pool.query<Model>("SELECT input_price,output_price,cached_input_price,reasoning_price FROM agent_models WHERE provider='openai' AND model_id=$1", [settings.guardrails.injectionModel]);
        if (!price) return await fail("The prompt screening model is missing from Agent settings.", 503);
        const screen = createOpenAI({ apiKey: openaiKey });
        const check = await checkInjection(screen.chat(settings.guardrails.injectionModel), question, settings.guardrails.strictness, signal, settings.toolGroups.workspace);
        screeningCost = tokenCostMicroUsd({ ...check.usage, cachedInput: 0, reasoning: 0 }, { input: price.input_price, output: price.output_price, cachedInput: price.cached_input_price });
        if (check.blocked) {
          const category = check.verdict.kind === "data-exfiltration" ? "data-exfiltration" : "prompt-injection";
          const action = settings.guardrails.mode === "block" ? "blocked" : "warned";
          await report("injection-check", { category, severity: "high" }, action, question);
          if (action === "blocked") {
            await pool.query(
              "UPDATE agent_runs SET status='blocked',guardrail_flags=$2,latency_ms=$3,input_tokens=$4,output_tokens=$5,cost_micro_usd=$6 WHERE id=$1",
              [run, JSON.stringify([...guardrailFlags]), Date.now() - started, check.usage.input, check.usage.output, screeningCost.toString()],
            );
            if (screeningCost > 0n) await budgetAlerts(settings, owners, user, run);
            return await fail(BLOCKED, 422);
          }
        }
      }
    }

    const tools: { name: string; ok: boolean }[] = [];
    const writing = settings.toolGroups.write && settings.maxWrites > 0 && (settings.writeAccess === "members" || isOwner(company, user.id));
    if (continuing && approvedCalls.size && !writing) return await fail("Your account no longer has access to agent writes.", 403);
    const books = settings.toolGroups.read || writing ? await loadErpData(user, { bankReview: true }) : undefined;
    const owner = isOwner(company, user.id);
    let attachmentsRead = 0;
    const pageTitle = settings.pageContext ? ROUTES.find(({ path }) => path === input.data.page)?.title : undefined;
    const extraInstructions = [settings.extraInstructions, pageTitle ? `The ERP page open when this question was asked is ${pageTitle}.` : ""].filter(Boolean).join("\n");
    const writesLeft = { n: settings.maxWrites };
    const workspace = settings.toolGroups.workspace ? await connectWorkspaceTools({
      user: user.id, enabled: settings.workspaceTools, signal,
      onTool: (name, ok) => tools.push({ name, ok }),
      authorizeWrite: writing && process.env.TOOL_APPROVAL_SECRET ? async (name, callId) => {
        if (approvedCalls.get(callId) !== `tool-${name}` || writesLeft.n <= 0) throw new ValidationError("Workspace write requires approval");
        writesLeft.n--;
        const id = createHash("sha256").update(JSON.stringify([threadId, newMessage.id, callId])).digest("hex");
        const claim = await pool.query(
          "INSERT INTO audit(id,actor,action,detail) VALUES($1,$2,'Approved Google Workspace action',$3) ON CONFLICT DO NOTHING",
          [`agent-${id}`, user.id, name],
        );
        if (!claim.rowCount) throw new ValidationError("This approval has already been used");
      } : undefined,
    }) : undefined;
    closeWorkspace = workspace?.close;
    const agent = createReadOnlyAgent({
      externalTools: {
        ...workspace?.tools,
        ...(settings.toolGroups.read ? {
          find_erp_records: findErpRecordsTool(user, (name, ok) => tools.push({ name, ok })),
        } : {}),
      }, externalWrites: workspace?.writes,
      models: agentModels(provider, model.model_id, apiKey, input.data.effort), books, maxSteps: settings.maxSteps, maxOutputTokens: settings.maxOutputTokens,
      extraInstructions, readEnabled: settings.toolGroups.read, onTool: (name, ok) => tools.push({ name, ok }),
      onUsage: (input, output) => {
        usage.input += input;
        usage.output += output;
      },
      readFile: async (file) => {
        if (++attachmentsRead > 4) throw new ValidationError("Attachment limit reached for this request");
        return readScreenedAttachment(file, signal, moderate, (flag, issue) => report(flag, issue, "blocked", file.name));
      },
      // Current Claude models reject sampling parameters with a 400, so temperature is OpenAI-only.
      temperature: provider === "openai" ? settings.temperature : null,
      // Writes run as the signed-in user through the engine (roles, approvals mode and every rule
      // apply) and are audited as done by Smarty AI on their behalf (§7.3 B).
      writes: writing
        ? {
            isOwner: owner,
            workspaceBankImport: Boolean(workspace?.tools.workspace_sheets_get_values),
            act: (body, call) => {
              if (approvedCalls.get(call.id) !== `tool-${call.name}`)
                throw new ValidationError("This change requires approval");
              const id = createHash("sha256").update(JSON.stringify([threadId, newMessage.id, call.id])).digest("hex");
              return runAction(user.id, body, {
                id: `agent-${id}`, actorName: user.name, tool: call.name,
                reason: typeof body.reason === "string" ? body.reason : undefined,
              });
            },
            writesLeft,
          }
        : undefined,
    });
    let steps = 0;
    const messages = await validateUIMessages<AgentUIMessage>({ messages: history, tools: agent.tools as ToolSet });
    const costNow = () => screeningCost + tokenCostMicroUsd(usage, {
      input: model.input_price, cachedInput: model.cached_input_price, output: model.output_price,
      reasoning: model.reasoning_price ?? undefined,
    });
    async function saveRun(status: "ok" | "error" | "blocked") {
      await pool.query(
        `UPDATE agent_runs SET status=$2,input_tokens=$3,cached_input_tokens=$4,output_tokens=$5,reasoning_tokens=$6,
           cost_micro_usd=$7,steps=$8,tools=$9,latency_ms=$10,guardrail_flags=$11 WHERE id=$1`,
        [run, status, usage.input, usage.cachedInput, usage.output, usage.reasoning, costNow().toString(), steps, JSON.stringify(tools), Date.now() - started, JSON.stringify([...guardrailFlags])],
      );
    }
    const result = await agent.stream({
      messages: await convertToModelMessages(messages),
      abortSignal: signal,
      onStepFinish: async ({ usage: step }) => {
        usage.input += step.inputTokens ?? 0;
        usage.output += step.outputTokens ?? 0;
        usage.cachedInput += Math.min(step.inputTokens ?? 0, step.inputTokenDetails.cacheReadTokens ?? 0);
        usage.reasoning += Math.min(step.outputTokens ?? 0, step.outputTokenDetails.reasoningTokens ?? 0);
        steps++;
        await saveRun("error");
      },
      onFinish: async ({ finishReason }) => saveRun(finishReason === "error" ? "error" : "ok"),
    });
    result.consumeStream(); // finish and save even if the browser disconnects
    let rejected = false;
    const stream = result.toUIMessageStream<AgentUIMessage>({
      originalMessages: messages,
      // Server-side ids, so every saved answer is a new row (AI SDK persistence guide, "Message IDs").
      generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
      sendReasoning: false,
      // Per-run footer (§7.5): model, tokens, cost, time — sent with the finished answer.
      messageMetadata: ({ part }) =>
        part.type === "finish"
          ? { model: model.model_id, inputTokens: usage.input, outputTokens: usage.output, costMicroUsd: costNow().toString(), ms: Date.now() - started }
          : undefined,
      onEnd: async ({ messages: all, responseMessage, outcome }) => {
        await closeWorkspace?.();
        if (costNow() > 0n) await budgetAlerts(settings, owners, user, run);
        if (outcome.status === "failed") {
          rejected = true;
          await noteFailure?.("The AI Agent could not finish the response.").catch(() => {});
          return;
        }
        const answer = messageText(responseMessage);
        try {
          if (containsSecret(answer) || containsSecret(JSON.stringify(responseMessage.parts))) {
            rejected = true;
            await report("output-secret", { category: "data-exfiltration", severity: "high" }, "blocked", "[Sensitive output withheld]");
          } else if (answer) {
            const flagged = await moderate(answer);
            if (flagged) {
              rejected = true;
              await report("output-moderation", moderationIncident(Object.fromEntries(Object.entries(flagged.categories))), "blocked", "[Flagged output withheld]");
            }
          }
          if (rejected) {
            await saveRun("blocked");
            await noteFailure?.(BLOCKED).catch(() => {});
            return;
          }
        } catch {
          rejected = true;
          await saveRun("error").catch(() => {});
          return;
        }
        const asked = openApprovals(all.at(-1));
        if (asked) await pool.query("UPDATE agent_runs SET approvals_asked=approvals_asked+$2 WHERE id=$1", [run, asked]).catch(() => {});
        await saveThread(user.id, threadId, all).catch((e) => console.error("[agent] conversation not saved", e instanceof Error ? e.name : e));
      },
      onError: () => "The AI Agent could not finish the response.",
    });
    // Do not expose even a partial output or tool payload before the final guardrail check.
    const checked = stream.pipeThrough(holdForOutputCheck(() => !rejected, BLOCKED));
    return createUIMessageStreamResponse({
      stream: checked,
      headers: { "Cache-Control": "no-store", "X-Crossy-Agent-Run": run },
      consumeSseStream: async ({ stream }) => {
        const reader = stream.getReader();
        while (!(await reader.read()).done) { /* Finish moderation and persistence if the browser disconnects. */ }
      },
    });
  } catch (error) {
    await closeWorkspace?.();
    if ((error as { code?: string })?.code === "42P01") return jsonError("The AI Agent database migration is required", 503);
    if (error instanceof ValidationError) return await fail(error.message, error.status);
    // A saved key encrypted under a different AGENT_KEYS_ENCRYPTION_KEY (e.g. local .env.local vs Vercel).
    if (error instanceof Error && error.message === "Provider credential could not be decrypted")
      return await fail("The saved AI provider key cannot be read on this server. An owner should re-enter it in Agent settings › API keys, or this server needs the same AGENT_KEYS_ENCRYPTION_KEY it was saved with.", 503);
    console.error("[agent]", error instanceof Error ? `${error.name}: ${error.message.slice(0, 300)}` : "Unknown error");
    return await fail("The AI Agent could not process the request", 500);
  }
}
