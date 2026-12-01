"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowUp, Brain, FilePen, Paperclip, ShieldCheck, Square, Wrench, X } from "lucide-react";
import { cn } from "cn";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupText, InputGroupTextarea } from "@/components/ui/input-group";
import { Message, MessageContent, MessageFooter } from "@/components/ui/message";
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller";
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { AssistantMarkdown } from "../assistant/markdown";
import { saveDraft, type AssistantDraft } from "../assistant/drafts";

export type { AgentMessageMetadata, AgentUIMessage } from "./types";
import type { AgentUIMessage } from "./types";
import { useWorkspaceConnected } from "./workspace-connection";
import { chosenRequest, ModelPicker, useModelChoice } from "./model-picker";
import { CROSSY_FOLDER } from "../lib/crossy-folder";
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENT_BYTES, type Attachment } from "../lib/attachments";
import { uploadAttachment } from "../lib/attachments-client";
import { StatementImport } from "../dialogs/banking";
import { useUI } from "../ui/feedback";

const TOOL_LABELS: Record<string, [string, string]> = {
  run_report: ["Running a report", "Ran a report"],
  search_transactions: ["Searching transactions", "Searched transactions"],
  get_transaction: ["Opening a transaction", "Opened a transaction"],
  account_balances: ["Reading account balances", "Read account balances"],
  contacts: ["Checking customers and suppliers", "Checked customers and suppliers"],
  lookup_products: ["Looking up products", "Looked up products"],
  bank_review: ["Reviewing bank lines", "Reviewed bank lines"],
  accounting_checks: ["Checking the books", "Checked the books"],
  check_journal_draft: ["Checking a journal", "Checked a journal"],
  budget_vs_actual: ["Comparing budgets", "Compared budgets"],
  reconciliation_status: ["Checking reconciliations", "Checked reconciliations"],
  read_attachment: ["Reading the file", "Read the file"],
  draft_expense: ["Preparing a draft expense", "Prepared a draft expense"],
  draft_journal_entry: ["Preparing a draft journal entry", "Prepared a draft journal entry"],
  create_expense: ["Recording an expense", "Recorded an expense"],
  create_journal_entry: ["Recording a journal entry", "Recorded a journal entry"],
  create_bill: ["Recording a bill", "Recorded a bill"],
  categorise_bank_line: ["Categorising a bank line", "Categorised a bank line"],
  match_bank_line: ["Matching a bank line", "Matched a bank line"],
  create_bank_rule: ["Creating a bank rule", "Created a bank rule"],
  create_contact: ["Adding a contact", "Added a contact"],
  create_product: ["Adding a product", "Added a product"],
  set_exchange_rate: ["Setting an exchange rate", "Set an exchange rate"],
  run_recurring: ["Running recurring transactions", "Ran recurring transactions"],
};

/** What the approval card asks, per write tool (§7.3 B). */
const APPROVAL_TITLES: Record<string, string> = {
  create_expense: "Record this expense?",
  create_journal_entry: "Record this journal entry?",
  create_bill: "Record this bill?",
  categorise_bank_line: "Categorise this bank line?",
  match_bank_line: "Match this bank line?",
  create_bank_rule: "Create this bank rule?",
  import_workspace_bank_lines: "Import these bank statement rows?",
  create_contact: "Add this contact?",
  create_product: "Add this product or service?",
  set_exchange_rate: "Set this exchange rate?",
  run_recurring: "Run due recurring transactions?",
  create_document: "Create this transaction?",
  update_contact: "Update this contact?",
  update_product: "Update this product or service?",
  change_document_status: "Change this transaction’s status?",
  change_period_status: "Change this accounting period’s status?",
};

const label = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
function Value({ v }: { v: unknown }) {
  const show = (value: unknown) => value && typeof value === "object" ? JSON.stringify(value) : String(value);
  if (Array.isArray(v))
    return (
      <ul className="flex flex-col gap-0.5">
        {v.map((x, i) => (
          <li key={i}>{x && typeof x === "object" ? Object.entries(x).filter(([, y]) => y !== "" && y != null).map(([k, y]) => `${label(k)}: ${show(y)}`).join(" · ") : show(x)}</li>
        ))}
      </ul>
    );
  return <>{typeof v === "boolean" ? (v ? "Yes" : "No") : show(v)}</>;
}

/** Approval card for a write tool: nothing runs until the user approves (signed on the server). */
function ApprovalCard({ name, input, onAnswer, disabled }: { name: string; input: unknown; onAnswer: (approved: boolean) => void; disabled: boolean }) {
  let fields = input && typeof input === "object" ? Object.entries(input as Record<string, unknown>).filter(([, v]) => v !== "" && v != null) : [];
  if (name === "perform_erp_action") {
    const raw = fields.find(([key]) => key === "fields")?.[1];
    if (typeof raw === "string") {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          fields = [...fields.filter(([key]) => key !== "fields"), ...Object.entries(parsed)];
        }
      } catch { /* Show malformed input as received. */ }
    }
  }
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-card p-4 text-sm shadow-card" role="group" aria-label="Approval needed">
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">
          <ShieldCheck className="size-3.5" aria-hidden /> Approval required
        </span>
        <span className="text-base">{APPROVAL_TITLES[name] ?? "Allow this change?"}</span>
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {fields.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{label(k)}</dt>
            <dd className="min-w-0 break-words"><Value v={v} /></dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">Runs as you and follows the company’s accounting rules.</p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={disabled} onClick={() => onAnswer(false)}>Deny</Button>
        <Button disabled={disabled} onClick={() => onAnswer(true)}>Approve</Button>
      </div>
    </div>
  );
}

const SUGGESTIONS = ["What are my overdue invoices?", "How much cash do we have, and what is our runway?", "Which expenses grew most this month?", "Are there bank lines waiting to be categorised?"];
/** Shown once Google Workspace is connected: files are created in, and first looked for in, the Crossy folder. */
const WORKSPACE_SUGGESTIONS: { label: string; prompts: string[] }[] = [
  {
    label: "Create in Google",
    prompts: [
      "Put this month's profit and loss into a new Google Sheet",
      "Export the list of unpaid bills to a Google Sheet",
      "Write a month-end memo for last month in a Google Doc",
      "Draft a payment reminder letter to our most overdue customer in a Google Doc",
    ],
  },
  {
    label: "Read from Google",
    prompts: [
      `What files are in my "${CROSSY_FOLDER}" folder?`,
      "Open the latest Google Sheet I made with Smarty and summarise it",
      "Find receipts from this month in my Google Drive",
      "Read the bank lines in my Google Sheet and preview them for import",
    ],
  },
];

const usd = (micro?: string) => (micro ? `$${(Number(micro) / 1_000_000).toFixed(micro.length > 4 ? 4 : 6)}` : "");

function ToolRow({ part }: { part: Extract<AgentUIMessage["parts"][number], { toolCallId: string }> }) {
  const name = part.type.startsWith("tool-") ? part.type.slice(5) : "dynamicToolName" in part ? String(part.dynamicToolName) : "tool";
  const [running, done] = TOOL_LABELS[name] ?? [`Using ${name}`, `Used ${name}`];
  const state = "state" in part ? part.state : undefined;
  if (state === "output-error")
    return (
      <TraceLine status="error">
        <TraceIcon>
          <Wrench />
        </TraceIcon>
        <TraceTitle>Failed to {done.charAt(0).toLowerCase() + done.slice(1)}</TraceTitle>
      </TraceLine>
    );
  if (state === "output-denied")
    return (
      <TraceLine>
        <TraceIcon>
          <Wrench />
        </TraceIcon>
        <TraceTitle>Not approved: {running.charAt(0).toLowerCase() + running.slice(1)}</TraceTitle>
      </TraceLine>
    );
  if (state === "approval-requested")
    return (
      <TraceLine>
        <TraceIcon>
          <ShieldCheck />
        </TraceIcon>
        <TraceTitle>Waiting for your approval</TraceTitle>
      </TraceLine>
    );
  if (state !== "output-available")
    return (
      <TraceLine status="running">
        <TraceIcon>
          <Wrench />
        </TraceIcon>
        <TraceTitle>{running}</TraceTitle>
      </TraceLine>
    );
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon>
            <Wrench />
          </TraceIcon>
          <TraceTitle>{done}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <pre className="max-h-56 overflow-auto rounded-md bg-muted p-2 text-xs">{JSON.stringify("output" in part ? part.output : null, null, 2)}</pre>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** A draft prepared by draft_expense / draft_journal_entry: never saved, opened in the normal form. */
function DraftCard({ draft, onOpen }: { draft: AssistantDraft; onOpen: (d: AssistantDraft) => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
      <p className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <FilePen className="size-3.5" aria-hidden /> Draft · not saved
      </p>
      <p>{draft.summary}</p>
      <Button size="sm" className="self-start" onClick={() => onOpen(draft)}>
        Review in form
      </Button>
    </div>
  );
}

function AssistantTurn({ message, onDraft, onApproval, busy }: { message: AgentUIMessage; onDraft: (d: AssistantDraft) => void; onApproval: (id: string, approved: boolean) => void; busy: boolean }) {
  // One Trace per run of activity parts; a text part ends the run (shadcn chat rules).
  const blocks: React.ReactNode[] = [];
  let run: React.ReactNode[] = [];
  const flush = (key: string) => {
    if (run.length) blocks.push(<Trace key={`t-${key}`}>{run}</Trace>);
    run = [];
  };
  message.parts.forEach((part, i) => {
    if (part.type === "text") {
      flush(String(i));
      if (part.text.trim()) blocks.push(<AssistantMarkdown key={i} text={part.text} />);
    } else if (part.type === "reasoning" && part.text.trim()) {
      run.push(
        <TraceCollapsible key={i}>
          <TraceCollapsibleTrigger>
            <TraceLine status={part.state === "streaming" ? "running" : undefined}>
              <TraceIcon>
                <Brain />
              </TraceIcon>
              <TraceTitle>{part.state === "streaming" ? "Thinking" : "Thought"}</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>{part.text}</TraceCollapsibleContent>
        </TraceCollapsible>,
      );
    } else if (isToolUIPart(part)) {
      run.push(<ToolRow key={i} part={part} />);
      if (part.state === "approval-requested" && !part.approval.isAutomatic) {
        const approval = part.approval;
        flush(String(i));
        blocks.push(<ApprovalCard key={`a${i}`} name={part.type.startsWith("tool-") ? part.type.slice(5) : "tool"} input={part.input} disabled={busy} onAnswer={(ok) => onApproval(approval.id, ok)} />);
      }
      const output = part.state === "output-available" ? (part.output as { draft?: AssistantDraft } | undefined) : undefined;
      if (output?.draft && typeof output.draft === "object") {
        flush(String(i));
        blocks.push(<DraftCard key={`d${i}`} draft={output.draft} onOpen={onDraft} />);
      }
    }
  });
  flush("end");
  const meta = message.metadata;
  return (
    <Message align="start">
      <MessageContent className="w-full gap-2 text-sm">
        {blocks}
        {meta?.model && (
          <MessageFooter>
            {[meta.model, meta.inputTokens !== undefined ? `${meta.inputTokens.toLocaleString()} in · ${meta.outputTokens?.toLocaleString() ?? 0} out` : "", usd(meta.costMicroUsd), meta.ms ? `${(meta.ms / 1000).toFixed(1)} s` : ""].filter(Boolean).join(" · ")}
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  );
}

/**
 * The Smarty AI Agent chat (CLAUDE.md §7.5): used by the Agent app page and the top-bar panel.
 * Sends only the new message; the server loads and saves the conversation.
 */
export function AgentChat({ threadId, folderId, initialMessages = [], onNavigate, onFirstMessage, onFinish, compact, page }: { threadId: string; folderId?: string; initialMessages?: AgentUIMessage[]; onNavigate?: () => void; onFirstMessage?: () => void; onFinish?: () => void; compact?: boolean; page?: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { dialog, toast } = useUI();
  const workspace = useWorkspaceConnected();
  const [input, setInput] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const choice = useModelChoice();
  const { messages, sendMessage, status, stop, error, addToolApprovalResponse } = useChat<AgentUIMessage>({
    id: threadId,
    messages: initialMessages,
    onFinish: ({ messages: finished }) => {
      onFinish?.();
      if (finished.at(-1)?.parts.some((part) => isToolUIPart(part) && part.state === "output-available" && part.approval?.approved))
        void qc.invalidateQueries({ queryKey: ["erp"] });
    },
    transport: new DefaultChatTransport({
      api: "/api/agent",
      prepareSendMessagesRequest: ({ messages: all, id, body }) => ({ body: { ...body, ...chosenRequest(), id, message: all[all.length - 1] } }),
    }),
    // After the user answers every approval card, the answer goes back to continue the run.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });
  const busy = status === "submitted" || status === "streaming";
  const awaitingApproval = messages.at(-1)?.parts.some(
    (part) => isToolUIPart(part) && part.state === "approval-requested" && !part.approval.isAutomatic,
  );
  const addFile = async (file: File) => {
    setUploading(true);
    try {
      if (file.name.toLowerCase().endsWith(".csv") || file.type === "text/csv") {
        if (file.size > MAX_ATTACHMENT_BYTES) throw Error("Choose a CSV file up to 4 MB");
        dialog("Import bank statement CSV", <StatementImport initialCsv={await file.text()} />);
      } else {
        const attachment = await uploadAttachment(file);
        setFiles((current) => [...current, attachment]);
        void qc.invalidateQueries({ queryKey: ["erp", "attachments"] });
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  };
  const send = (text: string) => {
    const t = text.trim();
    if ((!t && !files.length) || busy || uploading || awaitingApproval) return;
    const attachments = files.map((file) => `${file.name} (attachment id: ${file.id})`).join("\n");
    const message = attachments ? `${t || "Review these uploaded files."}\n\nERP attachments:\n${attachments}` : t;
    if (message.length > 8000) {
      toast("Shorten the message to fit the attachments.", "error");
      return;
    }
    if (!messages.length) onFirstMessage?.();
    void sendMessage({ text: message }, { body: { page, folderId } });
    setInput("");
    setFiles([]);
  };
  const openDraft = (draft: AssistantDraft) => {
    const id = saveDraft(draft);
    onNavigate?.();
    router.push(`/app/${draft.kind === "expense" ? "expense" : "journalentry"}/new?draft=${id}`);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className={cn("min-h-0 flex-1", messages.length === 0 && "overflow-y-auto overscroll-contain")}
        onClick={(e) => (e.target as HTMLElement).closest("a[href^='/app/']") && onNavigate?.()}
      >
        {messages.length === 0 ? (
          <div className="flex min-h-full flex-col justify-end gap-2 p-4">
            <p className="text-sm text-muted-foreground">Ask about your books. The agent reads reports and transactions and can prepare drafts. When owners allow changes, every change waits for your approval first.</p>
            <div className={compact ? "flex flex-col gap-2" : "grid gap-2 sm:grid-cols-2"}>
              {SUGGESTIONS.map((s) => (
                <Button key={s} variant="outline" className="h-auto justify-start py-2 text-left whitespace-normal" onClick={() => send(s)}>
                  {s}
                </Button>
              ))}
            </div>
            {workspace && WORKSPACE_SUGGESTIONS.map((group) => (
              <div key={group.label} className="mt-2 flex flex-col gap-2">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{group.label}</p>
                <div className={compact ? "flex flex-col gap-2" : "grid gap-2 sm:grid-cols-2"}>
                  {group.prompts.map((s) => (
                    <Button key={s} variant="outline" className="h-auto justify-start py-2 text-left whitespace-normal" onClick={() => send(s)}>
                      {s}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <MessageScrollerProvider autoScroll>
            <MessageScroller className="h-full">
              <MessageScrollerViewport>
                <MessageScrollerContent className="p-4">
                  {messages.map((m) => (
                    <MessageScrollerItem key={m.id} messageId={m.id} scrollAnchor={m.role === "user"}>
                      {m.role === "user" ? (
                        <Message align="end">
                          <MessageContent>
                            <Bubble variant="default" align="end">
                              <BubbleContent className="whitespace-pre-wrap">{m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</BubbleContent>
                            </Bubble>
                          </MessageContent>
                        </Message>
                      ) : (
                        <AssistantTurn message={m} onDraft={openDraft} busy={busy} onApproval={(id, approved) => void addToolApprovalResponse({ id, approved })} />
                      )}
                    </MessageScrollerItem>
                  ))}
                  {status === "submitted" && (
                    <MessageScrollerItem messageId="pending">
                      <Trace>
                        <TraceLine status="running">
                          <TraceIcon>
                            <Brain />
                          </TraceIcon>
                          <TraceTitle>Thinking</TraceTitle>
                        </TraceLine>
                      </Trace>
                    </MessageScrollerItem>
                  )}
                  {error && (
                    <MessageScrollerItem messageId="error">
                      <p className="text-sm text-destructive">{agentError(error)}</p>
                    </MessageScrollerItem>
                  )}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        )}
      </div>
      <form
        className="shrink-0 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        {files.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-2">
            {files.map((file) => (
              <li key={file.id} className="flex max-w-full items-center gap-1 rounded-md border bg-muted px-2 py-1 text-xs">
                <span className="truncate">{file.name}</span>
                <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${file.name} from message`} onClick={() => setFiles((current) => current.filter((item) => item.id !== file.id))}><X aria-hidden /></Button>
              </li>
            ))}
          </ul>
        )}
        <input ref={fileInput} type="file" className="hidden" accept={`${ATTACHMENT_ACCEPT},.csv,text/csv`} onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void addFile(file);
        }} />
        <InputGroup>
          <InputGroupTextarea
            aria-label="Ask the Smarty AI Agent"
            placeholder={awaitingApproval ? "Approve or deny the pending changes to continue" : "Ask about your books…"}
            disabled={awaitingApproval}
            rows={2}
            maxLength={8000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
          />
          <InputGroupAddon align="block-end">
            <InputGroupButton type="button" size="icon-xs" variant="outline" aria-label="Upload attachment or bank CSV"
              title={uploading ? "Uploading…" : "Upload attachment or bank CSV"} disabled={uploading || busy || awaitingApproval || files.length >= 4}
              onClick={() => fileInput.current?.click()}><Paperclip aria-hidden /></InputGroupButton>
            <ModelPicker choice={choice} disabled={busy} />
            <InputGroupText className="mr-auto hidden text-xs sm:inline">Answers can be wrong; check figures in the reports.</InputGroupText>
            {busy ? (
              <InputGroupButton variant="outline" size="icon-xs" aria-label="Stop" onClick={() => stop()}>
                <Square />
              </InputGroupButton>
            ) : (
              <InputGroupButton type="submit" variant="default" size="icon-xs" aria-label="Send" disabled={awaitingApproval || uploading || (!input.trim() && !files.length)}>
                <ArrowUp />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  );
}

/** The route answers errors as JSON {error}; show that message rather than a generic one. */
function agentError(error: Error) {
  try {
    const body = JSON.parse(error.message) as { error?: string };
    if (body.error) return body.error;
  } catch {
    // not JSON
  }
  return error.message || "The agent could not answer. Please try again.";
}
