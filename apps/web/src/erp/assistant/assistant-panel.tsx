"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { routeForPath } from "../shell/routes";
import { AgentChat } from "../agent/agent-chat";
import { createContext, useCallback, useContext, useEffect, useRef, useState, Suspense, type ReactNode } from "react";
import { ArrowUp, FilePen, Loader2, RotateCcw, Sparkles, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent } from "@/components/ui/message";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { AssistantMarkdown } from "./markdown";
import { saveDraft, type AssistantDraft } from "./drafts";

type Entry = { role: "user" | "assistant"; text: string; drafts?: AssistantDraft[]; tools?: string[]; error?: string; pending?: boolean };

const TOOL_LABELS: Record<string, string> = {
  run_report: "Running a report",
  search_transactions: "Searching transactions",
  get_transaction: "Opening a transaction",
  account_balances: "Reading account balances",
  contacts: "Checking customers and suppliers",
  draft_expense: "Preparing a draft expense",
  draft_journal_entry: "Preparing a draft journal entry",
};

const SUGGESTIONS = ["Who owes us money right now?", "What did we spend this month, by category?", "How much cash is in our bank accounts?", "Show unpaid bills that are overdue"];

const Ctx = createContext<{ open: () => void }>({ open: () => {} });
export const useAssistant = () => useContext(Ctx);

/**
 * Smarty Assistant / AI Agent: a round button at the bottom-right of every screen opens the chat as a
 * popup (also opened by the top bar ✦ and Reports › Ask a question). The popup stays mounted, so a
 * conversation survives closing and reopening. Clicking anywhere outside it, Esc or the button closes it.
 */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const open = useCallback(() => setOpen(true), []);
  // When owners have switched the Smarty AI Agent on (Phase 10), the panel uses it; until then the
  // earlier assistant keeps working, so no one loses the feature.
  const agent = useQuery({
    queryKey: ["agent", "status"],
    queryFn: async (): Promise<{ enabled: boolean; allowed: boolean; pageContext?: boolean }> => {
      const res = await fetch("/api/agent/status", { cache: "no-store" });
      return res.ok ? res.json() : { enabled: false, allowed: false };
    },
    staleTime: 60_000,
  });
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Popover
        open={isOpen}
        onOpenChange={setOpen}
      >
        <PopoverTrigger
          render={<Button size="icon-lg" className="fixed right-4 bottom-4 z-30 size-12 rounded-full shadow-lg print:hidden" />}
          aria-label={isOpen ? "Close Smarty AI Agent" : "Open Smarty AI Agent"}
        >
          {isOpen ? <X /> : <Sparkles />}
        </PopoverTrigger>
        <PopoverContent
          keepMounted
          side="top"
          align="end"
          sideOffset={12}
          className="h-[min(40rem,calc(100dvh-6rem))] max-h-(--available-height) w-[min(26rem,calc(100vw-2rem))] gap-0 overflow-hidden p-0"
        >
          {agent.data?.enabled && agent.data.allowed ? <Suspense><AgentPanel pageContext={agent.data.pageContext === true} onNavigate={() => setOpen(false)} /></Suspense> : <AssistantChat onNavigate={() => setOpen(false)} />}
        </PopoverContent>
      </Popover>
    </Ctx.Provider>
  );
}

/** The top-bar panel on the Smarty AI Agent: one conversation per panel session, "New chat" starts another. */
function AgentPanel({ onNavigate, pageContext }: { onNavigate: () => void; pageContext: boolean }) {
  const pathname = usePathname();
  const page = pageContext ? routeForPath(pathname)?.path : undefined;
  const [thread, setThread] = useState(() => crypto.randomUUID());
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PopoverHeader className="shrink-0 border-b p-3">
        <PopoverTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-brand-dark" aria-hidden /> Smarty AI Agent
        </PopoverTitle>
        <PopoverDescription className="flex flex-wrap items-center gap-x-3">
          <span>Answers from your books; drafts are never saved by the agent.</span>
          <Link href={`/app/agent?thread=${thread}`} className="text-brand-dark hover:underline" onClick={onNavigate}>
            Open full screen
          </Link>
          <button type="button" className="text-brand-dark hover:underline" onClick={() => setThread(crypto.randomUUID())}>
            New chat
          </button>
        </PopoverDescription>
      </PopoverHeader>
      <div className="min-h-0 flex-1">
        <AgentChat key={thread} threadId={thread} onNavigate={onNavigate} page={page} compact />
      </div>
    </div>
  );
}

function AssistantChat({ onNavigate }: { onNavigate: () => void }) {
  const router = useRouter();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [draftError, setDraftError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [entries]);

  const ask = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q || abort.current) return;
      const history = [...entries.filter((e) => !e.error && e.text.trim()), { role: "user" as const, text: q }].slice(-40);
      if (history[0].role === "assistant") history.shift();
      setEntries((list) => [...list, { role: "user", text: q }, { role: "assistant", text: "", pending: true, tools: [], drafts: [] }]);
      setInput("");
      setBusy(true);
      const controller = new AbortController();
      abort.current = controller;
      const update = (fn: (e: Entry) => Entry) => setEntries((list) => [...list.slice(0, -1), fn(list[list.length - 1])]);
      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: history.map((e) => ({ role: e.role, content: e.text.slice(0, 8000) })) }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw Error((await res.json().catch(() => null))?.error ?? "The assistant could not answer.");
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const ev = JSON.parse(line) as { type: string; text?: string; name?: string; draft?: AssistantDraft; error?: string };
            if (ev.type === "text") update((e) => ({ ...e, text: e.text + ev.text }));
            else if (ev.type === "tool") update((e) => ({ ...e, tools: [...(e.tools ?? []), ev.name!] }));
            else if (ev.type === "draft") update((e) => ({ ...e, drafts: [...(e.drafts ?? []), ev.draft!] }));
            else if (ev.type === "error") update((e) => ({ ...e, error: ev.error }));
          }
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") update((e) => ({ ...e, error: (err as Error).message }));
      } finally {
        update((e) => ({ ...e, pending: false }));
        setBusy(false);
        abort.current = null;
      }
    },
    [entries],
  );

  const reviewDraft = (draft: AssistantDraft) => {
    const id = saveDraft(draft);
    if (!id) {
      setDraftError("The draft could not be opened. Check that this browser allows session storage.");
      return;
    }
    setDraftError("");
    onNavigate();
    router.push(`/app/${draft.kind === "expense" ? "expense" : "journalentry"}/new?draft=${id}`);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PopoverHeader className="border-b p-3">
        <PopoverTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-brand-dark" aria-hidden /> Smarty Assistant
        </PopoverTitle>
        <PopoverDescription>Ask about your books. It reads reports and transactions and can prepare drafts for you to review; it never saves or posts anything.</PopoverDescription>
      </PopoverHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4" onClick={(e) => (e.target as HTMLElement).closest("a[href^='/app/']") && onNavigate()}>
        {entries.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">Try asking:</p>
            {SUGGESTIONS.map((s) => (
              <Button key={s} variant="outline" className="h-auto justify-start py-2 text-left whitespace-normal" onClick={() => ask(s)}>
                {s}
              </Button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-4" aria-live="polite">
            {entries.map((e, i) =>
              e.role === "user" ? (
                <Message key={i} align="end">
                  <Bubble variant="tinted">
                    <BubbleContent className="whitespace-pre-wrap">{e.text}</BubbleContent>
                  </Bubble>
                </Message>
              ) : (
                <Message key={i}>
                  <MessageContent className="w-full gap-2 text-sm">
                    {!!e.tools?.length && e.pending && !e.text && (
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="size-3 animate-spin" aria-hidden /> {TOOL_LABELS[e.tools.at(-1)!] ?? "Working"}…
                      </p>
                    )}
                    {e.pending && !e.text && !e.tools?.length && (
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="size-3 animate-spin" aria-hidden /> Thinking…
                      </p>
                    )}
                    {e.text && <AssistantMarkdown text={e.text} />}
                    {e.drafts?.map((d, j) => (
                      <div key={j} className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3">
                        <p className="flex items-center gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                          <FilePen className="size-3.5" aria-hidden /> Draft · not saved
                        </p>
                        <p>{d.summary}</p>
                        <Button size="sm" className="self-start" onClick={() => reviewDraft(d)}>
                          Review in form
                        </Button>
                      </div>
                    ))}
                    {e.error && <p className="text-sm text-destructive">{e.error}</p>}
                  </MessageContent>
                </Message>
              ),
            )}
          </div>
        )}
        <div ref={end} />
      </div>

      {draftError && <p role="alert" className="px-3 py-2 text-sm text-destructive">{draftError}</p>}
      <form
        className="flex items-end gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
      >
        {entries.length > 0 && !busy && (
          <Button type="button" variant="ghost" size="icon" aria-label="New conversation" onClick={() => { setEntries([]); setDraftError(""); }}>
            <RotateCcw aria-hidden />
          </Button>
        )}
        <Textarea
          aria-label="Ask Smarty Assistant"
          placeholder="Ask about your books…"
          rows={2}
          maxLength={4000}
          className="min-h-10 flex-1 resize-none"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void ask(input);
            }
          }}
        />
        {busy ? (
          <Button type="button" size="icon" variant="outline" aria-label="Stop" onClick={() => abort.current?.abort()}>
            <Square aria-hidden />
          </Button>
        ) : (
          <Button type="submit" size="icon" aria-label="Send" disabled={!input.trim()}>
            <ArrowUp aria-hidden />
          </Button>
        )}
      </form>
    </div>
  );
}
