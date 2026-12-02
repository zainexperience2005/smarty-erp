"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, Cell, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Download, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { postAction, useErp } from "../lib/api";
import { download } from "../lib/format";
import { DateRangeChip, FilterBar, FilterSelect, PageHeader, StatusBadge, resolveRange, type DateRange, printPage } from "../kit";
import { DialogForm, InfoNote, SelectInput, TextAreaInput, TextInput } from "../kit/fields";
import { SectionTitle, SimpleTable } from "../kit/simple-table";
import { useMutate, useUI } from "../ui/feedback";
import { WorkspaceConnection } from "../agent/workspace-connection";
import { useUsers } from "./users";
import { ScreenFrame } from "./screen";

/**
 * Smarty AI admin screens (CLAUDE.md §7.5, Phase 10.8): Runs & usage, Incidents and Agent
 * settings. Money is integer micro-USD from the server; it is only formatted here.
 */
const usd = (micro: string | number | null | undefined, digits = 4) => (micro == null ? "—" : `$${(Number(micro) / 1_000_000).toFixed(digits)}`);
const num = (v: string | number) => Number(v).toLocaleString("en-US");
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Request failed");
  return body as T;
}

const crumbs = (label: string) => [{ label: "Agent", href: "/app/agent" }, { label }];

/* ───────────────────────────── Runs & usage ───────────────────────────── */

type Run = {
  id: string;
  created: string;
  user_id: string;
  user_name: string;
  model: string;
  model_label: string;
  status: "ok" | "blocked" | "error" | "over-budget";
  input_tokens: string;
  output_tokens: string;
  cached_input_tokens: string;
  reasoning_tokens: string;
  cost_micro_usd: string;
  steps: number;
  tools: { name: string; ok: boolean }[];
  latency_ms: number;
};
type Usage = { owner: boolean; runs: Run[]; month: { spent: string; budget: number | null; day: number; days: number } };


export function AgentRunsScreen() {
  const [range, setRange] = useState<DateRange>({ preset: "thisMonth" });
  const [group, setGroup] = useState<"day" | "model" | "user">("day");
  const [status, setStatus] = useState("all");
  const span = resolveRange(range);
  const q = useQuery({
    queryKey: ["agent", "runs", span.from, span.to],
    queryFn: () => json<Usage>(`/api/agent/runs?${new URLSearchParams({ from: span.from ?? "", to: span.to ?? "" })}`),
  });
  const runs = useMemo(() => (q.data?.runs ?? []).filter((r) => status === "all" || r.status === status), [q.data, status]);
  const totals = useMemo(() => {
    const map = new Map<string, { runs: number; input: number; output: number; cost: number }>();
    for (const r of runs) {
      const key = group === "day" ? r.created.slice(0, 10) : group === "model" ? r.model_label : r.user_name;
      const t = map.get(key) ?? { runs: 0, input: 0, output: 0, cost: 0 };
      t.runs += 1;
      t.input += Number(r.input_tokens);
      t.output += Number(r.output_tokens);
      t.cost += Number(r.cost_micro_usd);
      map.set(key, t);
    }
    return [...map.entries()].sort((a, b) => (group === "day" ? b[0].localeCompare(a[0]) : b[1].cost - a[1].cost));
  }, [runs, group]);
  const m = q.data?.month;
  const forecast = m ? (Number(m.spent) / Math.max(1, m.day)) * m.days : 0;

  const exportCsv = () => {
    const rows = [["Date", "User", "Model", "Status", "Input tokens", "Output tokens", "Cached input", "Reasoning", "Cost USD", "Steps", "Tools", "ms"]].concat(
      runs.map((r) => [r.created, r.user_name, r.model_label, r.status, r.input_tokens, r.output_tokens, r.cached_input_tokens, r.reasoning_tokens, (Number(r.cost_micro_usd) / 1e6).toFixed(6), String(r.steps), r.tools.map((t) => t.name).join(" "), String(r.latency_ms)]),
    );
    download("agent-runs.csv", rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n"), "text/csv");
  };

  const owner = q.data?.owner === true;
  const used = m?.budget ? (Number(m.spent) / m.budget) * 100 : null;
  const totalCost = runs.reduce((t, r) => t + Number(r.cost_micro_usd), 0);
  const totalTokens = runs.reduce((t, r) => t + Number(r.input_tokens) + Number(r.output_tokens), 0);
  const monthLabel = new Date().toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "Asia/Karachi" });
  const chartData = totals.slice(0, 20).map(([label, total]) => ({ label: group === "day" ? dayLabel(label) : label, cost: total.cost / 1_000_000, runs: total.runs }));
  if (group === "day") chartData.reverse();
  const peak = Math.max(0, ...chartData.map((d) => d.cost));
  const left = m?.budget ? m.budget - Number(m.spent) : 0;

  return (
    <ScreenFrame wide>
      <PageHeader
        crumbs={crumbs("Runs & usage")}
        title="Runs & usage"
        description="Agent spend against the monthly budget, and every run with its model, tokens and cost."
        actions={
          owner ? (
            <Button variant="outline" size="lg" render={<Link href="/app/agent/settings?tab=budgets" />} nativeButton={false}>
              <SlidersHorizontal aria-hidden /> Adjust monthly budget
            </Button>
          ) : undefined
        }
      />
      <section className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" data-print-grid>
        <article className="flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-card">
          <header className="flex items-start justify-between gap-2">
            <h2 className="font-semibold">{owner ? "Monthly spend vs budget" : "Your spend this month"}</h2>
            <span className="rounded-full bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">{monthLabel}</span>
          </header>
          {m ? (
            <>
              <p className="text-2xl font-semibold tracking-tight tabular-nums">
                {usd(m.spent, 2)} <span className="text-sm font-normal text-muted-foreground">{m.budget ? `/ ${usd(m.budget, 2)} budget` : "· no monthly budget set"}</span>
              </p>
              {used !== null && (
                <div className="flex flex-col gap-1.5">
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${used.toFixed(1)}% of the monthly budget used`}>
                    <div className={cn("h-full rounded-full", used >= 100 ? "bg-destructive" : "bg-gradient-to-r from-primary to-brand-teal")} style={{ width: `${Math.min(100, used)}%` }} />
                  </div>
                  <p className="flex justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">{used.toFixed(1)}% used</span>
                    <span className={cn("font-mono", left < 0 ? "text-destructive" : "text-success")}>{left < 0 ? `${usd(-left, 2)} over` : `${usd(left, 2)} remaining`}</span>
                  </p>
                </div>
              )}
            </>
          ) : (
            <Skeleton className="h-16 w-full" />
          )}
          <dl className="mt-auto grid grid-cols-3 gap-3 border-t pt-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Runs in period</dt>
              <dd className="mt-0.5 text-base font-semibold tabular-nums">{q.isLoading ? "…" : num(runs.length)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Avg cost / run</dt>
              <dd className="mt-0.5 font-mono text-base font-semibold">{runs.length ? usd(totalCost / runs.length, 3) : "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Month-end forecast</dt>
              <dd className="mt-0.5 font-mono text-base font-semibold">{m ? usd(forecast, 2) : "…"}</dd>
            </div>
          </dl>
        </article>
        <article className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-5 shadow-card">
          <header className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold">Spend by {group}</h2>
              <p className="text-xs text-muted-foreground">
                {num(runs.length)} runs · {usd(totalCost, 2)} in the selected period
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-primary">{compactTokens(totalTokens)} tokens</span>
          </header>
          {chartData.length ? (
            <ChartContainer config={{ cost: { label: "Spend (USD)", color: "var(--primary)" } }} className="aspect-auto h-48 w-full">
              <BarChart accessibilityLayer data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={11} />
                <YAxis hide />
                <ChartTooltip content={<ChartTooltipContent formatter={(v, _n, item) => `$${Number(v).toFixed(4)} · ${(item.payload as { runs: number }).runs} runs`} />} />
                <Bar dataKey="cost" radius={[6, 6, 0, 0]} maxBarSize={36}>
                  {chartData.map((d, i) => (
                    <Cell key={i} fill={d.cost === peak ? "var(--primary)" : "var(--chart-3)"} />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          ) : (
            <p className="flex h-48 items-center justify-center text-sm text-muted-foreground">{q.isLoading ? "Loading…" : "No runs in this period."}</p>
          )}
        </article>
      </section>
      <FilterBar onPrint={printPage}>
        <DateRangeChip value={range} onChange={setRange} />
        <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All statuses" }, { value: "ok", label: "Completed" }, { value: "blocked", label: "Blocked" }, { value: "error", label: "Error" }, { value: "over-budget", label: "Over budget" }]} />
        <FilterSelect label="Totals by" value={group} onChange={(v) => setGroup(v as typeof group)} options={[{ value: "day", label: "Day" }, { value: "model", label: "Model" }, { value: "user", label: "User" }]} />
        <Button variant="outline" size="sm" className="ml-auto" onClick={exportCsv} disabled={!runs.length}>
          <Download data-icon="inline-start" />
          CSV
        </Button>
      </FilterBar>
      <SectionTitle>Recent runs</SectionTitle>
      <SimpleTable
        loading={q.isLoading}
        cols={["Run", "Date", ...(owner ? ["User"] : []), "Model", { label: "In / out tokens", align: "right" }, { label: "Cost", align: "right" }, { label: "Steps", align: "right" }, "Tools", "Status"]}
        rows={runs.slice(0, 500).map((r) => [
          <span key="id" className="font-mono text-xs font-medium text-primary">{r.id.slice(0, 8).toUpperCase()}</span>,
          <span key="d" className="whitespace-nowrap">{when(r.created)}</span>,
          ...(owner ? [r.user_name] : []),
          r.model_label,
          <span key="tk" className="font-mono text-[13px]">{`${num(r.input_tokens)} / ${num(r.output_tokens)}`}</span>,
          <span key="c" className="font-mono text-[13px]">{usd(r.cost_micro_usd)}</span>,
          String(r.steps),
          <span key="t" className="text-xs text-muted-foreground">{r.tools.map((t) => `${t.name}${t.ok ? "" : " ✕"}`).join(", ") || "—"}</span>,
          <StatusBadge key="s" status={RUN_STATUS[r.status]} />,
        ])}
        empty="No runs in this period."
      />
      <SectionTitle>Totals by {group}</SectionTitle>
      <SimpleTable
        dense
        loading={q.isLoading}
        cols={[group === "day" ? "Day" : group === "model" ? "Model" : "User", { label: "Runs", align: "right" }, { label: "Input tokens", align: "right" }, { label: "Output tokens", align: "right" }, { label: "Cost", align: "right" }]}
        rows={totals.map(([k, t]) => [k, num(t.runs), num(t.input), num(t.output), usd(t.cost)])}
        empty="No runs in this period."
      />
    </ScreenFrame>
  );
}

const RUN_STATUS: Record<Run["status"], string> = { ok: "Completed", blocked: "Blocked", error: "Error", "over-budget": "Over budget" };
const dayLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const compactTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/* ─────────────────────────────── Incidents ─────────────────────────────── */

type Incident = { id: string; created: string; user_name: string; category: string; severity: string; excerpt: string; action_taken: string; reviewed_at: string | null; reviewed_by_name: string | null };

export function AgentIncidentsScreen() {
  const qc = useQueryClient();
  const { toast } = useUI();
  const [show, setShow] = useState("open");
  const q = useQuery({ queryKey: ["agent", "incidents"], queryFn: () => json<{ incidents: Incident[] }>("/api/agent/incidents").then((r) => r.incidents) });
  const rows = (q.data ?? []).filter((i) => show === "all" || !i.reviewed_at);
  const review = async (id: string) => {
    try {
      await postAction({ action: "agentIncidentReview", id });
      toast("Marked as reviewed", "success");
      await qc.invalidateQueries({ queryKey: ["agent", "incidents"] });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  return (
    <ScreenFrame>
      <PageHeader crumbs={crumbs("Incidents")} title="Incidents" />
      <FilterBar onPrint={printPage}>
        <FilterSelect label="Show" value={show} onChange={setShow} options={[{ value: "open", label: "Not reviewed" }, { value: "all", label: "All incidents" }]} />
      </FilterBar>
      {q.error ? (
        <InfoNote tone="warn">{(q.error as Error).message}</InfoNote>
      ) : (
        <SimpleTable
          loading={q.isLoading}
          cols={["Date", "User", "Category", "Severity", "Excerpt", "Action", ""]}
          rows={rows.map((i) => [
            when(i.created),
            i.user_name,
            i.category,
            <Badge key="s" variant={i.severity === "high" || i.severity === "critical" ? "destructive" : "secondary"}>{i.severity}</Badge>,
            <span key="e" className="line-clamp-3 max-w-md text-xs">{i.excerpt}</span>,
            i.action_taken,
            i.reviewed_at ? (
              <span key="r" className="text-xs text-muted-foreground">Reviewed by {i.reviewed_by_name}</span>
            ) : (
              <Button key="r" size="sm" variant="outline" onClick={() => review(i.id)}>Mark reviewed</Button>
            ),
          ])}
          empty="No incidents. Blocked prompts appear here."
        />
      )}
    </ScreenFrame>
  );
}

/* ──────────────────────────────── Settings ──────────────────────────────── */

type Settings = {
  enabled: boolean;
  access: "owners" | "members" | "chosen";
  chosenUsers: string[];
  allowedModels: string[];
  temperature: number | null;
  maxSteps: number;
  maxOutputTokens: number;
  maxWrites: number;
  scheduledDocId: string | null;
  workspaceTools: { drive: boolean; docs: boolean; sheets: boolean; gmail: boolean };
  writeAccess: "owners" | "members";
  extraInstructions: string;
  pageContext: boolean;
  toolGroups: { read: boolean; write: boolean; workspace: boolean; scheduled: boolean };
  guardrails: { injectionCheck: boolean; injectionModel: string; strictness: "low" | "medium" | "high"; mode: "block" | "warn"; autoPauseAfter: number | null };
  monthlyBudgetMicroUsd: number | null;
  perUserBudgetMicroUsd: number | null;
  warningThresholds: number[];
  budgetMode: "hard-stop" | "warn";
  alertRecipients: { allOwners: boolean; users: string[]; emails: string[]; channels: ("in-app" | "email")[] };
  dataRetentionDays: number;
};
type ModelRow = {
  id: string;
  provider: "openai" | "anthropic" | "ai_gateway" | "groq" | "openrouter";
  model_id: string;
  label: string;
  input_price: string;
  cached_input_price: string;
  output_price: string;
  reasoning_price: string | null;
  context_window: number;
  enabled: boolean;
  is_default: boolean;
};
type KeyRow = { provider: string; name: string; last_four?: string; added_at?: string; last_tested_at?: string | null; last_test_passed?: boolean | null };
const agentKeyQuery = {
  queryKey: ["agent", "keys"],
  queryFn: () => json<{ keys: KeyRow[] }>("/api/agent/keys").then((result) => result.keys),
};

const settingsKey = ["agent", "settings"] as const;
const toMicro = (dollars: string) => (dollars.trim() === "" ? null : Math.round(Number(dollars) * 1_000_000));
const toDollars = (micro: number | string | null) => (micro == null ? "" : String(Number(micro) / 1_000_000));

const SETTINGS_TABS = ["general", "keys", "models", "tools", "guardrails", "budgets", "google", "evals"] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];

export function AgentSettingsScreen() {
  const { S } = useErp();
  const owner = S?.currentUser.isOwner;
  // The open tab lives in the URL (?tab=models), so a refresh, Back or a shared link reopens it.
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = params.get("tab");
  const tab: SettingsTab = SETTINGS_TABS.includes(requested as SettingsTab) ? (requested as SettingsTab) : "general";
  const selectTab = (value: unknown) => {
    const next = new URLSearchParams(params.toString());
    if (value === "general") next.delete("tab");
    else next.set("tab", String(value));
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const q = useQuery({
    queryKey: settingsKey,
    queryFn: () => postAction<{ settings: Settings; models: ModelRow[] }>({ action: "agentSettings" }),
    enabled: !!owner,
  });
  if (S && !owner)
    return (
      <ScreenFrame>
        <PageHeader crumbs={crumbs("Settings")} title="Agent settings" />
        <InfoNote>Only owners can change the agent settings.</InfoNote>
      </ScreenFrame>
    );
  const availableModels = q.data?.models.filter((model) => model.provider === "openai" || model.provider === "anthropic") ?? [];
  return (
    <ScreenFrame className="max-w-5xl">
      <PageHeader crumbs={crumbs("Settings")} title="Agent settings" />
      {q.error && <InfoNote tone="warn">{(q.error as Error).message}</InfoNote>}
      {!q.data ? (
        <Skeleton className="h-96 rounded-xl" />
      ) : (
        <Tabs value={tab} onValueChange={selectTab}>
          {/* Tabs wrap onto a second row on narrow screens instead of squeezing into each other. */}
          <TabsList className="w-full flex-wrap justify-start gap-0.5 group-data-horizontal/tabs:h-auto [&>[data-slot=tabs-trigger]]:h-7 [&>[data-slot=tabs-trigger]]:flex-none [&>[data-slot=tabs-trigger]]:px-2.5">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="keys">API keys</TabsTrigger>
            <TabsTrigger value="models">Models & prices</TabsTrigger>
            <TabsTrigger value="tools">Tools & approvals</TabsTrigger>
            <TabsTrigger value="guardrails">Guardrails</TabsTrigger>
            <TabsTrigger value="budgets">Budgets & alerts</TabsTrigger>
            <TabsTrigger value="google">Google Workspace</TabsTrigger>
            <TabsTrigger value="evals">Evaluations</TabsTrigger>
          </TabsList>
          <TabsContent value="general"><General s={q.data.settings} models={availableModels} /></TabsContent>
          <TabsContent value="keys"><ApiKeys /></TabsContent>
          <TabsContent value="models"><Models key={JSON.stringify(availableModels)} models={availableModels} /></TabsContent>
          <TabsContent value="tools"><ToolsTab s={q.data.settings} /></TabsContent>
          <TabsContent value="guardrails"><GuardrailsTab s={q.data.settings} models={availableModels} /></TabsContent>
          <TabsContent value="budgets"><BudgetsTab s={q.data.settings} /></TabsContent>
          <TabsContent value="google"><WorkspaceTab s={q.data.settings} /></TabsContent>
          <TabsContent value="evals"><EvaluationsTab /></TabsContent>
        </Tabs>
      )}
    </ScreenFrame>
  );
}

function Panel({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-4 flex flex-col gap-4 rounded-xl border bg-card p-4 md:p-5">
      <div>
        <SectionTitle>{title}</SectionTitle>
        {description && <p className="-mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = `t-${label.replace(/\W+/g, "-")}`;
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="text-sm">
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-muted-foreground">{hint}</span>}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

/** Saves a partial settings patch through the audited `agentSettings` action. */
function useSaveSettings() {
  const mutate = useMutate();
  const qc = useQueryClient();
  return async (patch: Partial<Settings>, success = "Agent settings saved") => {
    const r = await mutate({ action: "agentSettings", settings: patch }, { keepOpen: true, success });
    if (r) await qc.invalidateQueries({ queryKey: settingsKey });
    await qc.invalidateQueries({ queryKey: ["agent", "status"] });
    return r;
  };
}

function SaveBar({ dirty, onSave, onReset }: { dirty: boolean; onSave: () => void; onReset: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      <Button variant="outline" disabled={!dirty} onClick={onReset}>Cancel</Button>
      <Button disabled={!dirty} onClick={onSave}>Save</Button>
    </div>
  );
}

function useDraft<T>(initial: T) {
  const [draft, setDraft] = useState(initial);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  return { draft, set: (p: Partial<T>) => setDraft((d) => ({ ...d, ...p })), dirty, reset: () => setDraft(initial) };
}

function UserPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const users = useUsers(true);
  if (!users.data) return <Skeleton className="h-16" />;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {users.data.users.map((u) => (
        <li key={u.id} className="flex items-center gap-2">
          <Checkbox id={`u-${u.id}`} checked={value.includes(u.id)} onCheckedChange={(on) => onChange(on ? [...value, u.id] : value.filter((x) => x !== u.id))} />
          <label htmlFor={`u-${u.id}`} className="text-sm">{u.name} <span className="text-muted-foreground">{u.email}</span></label>
        </li>
      ))}
    </ul>
  );
}

function General({ s, models }: { s: Settings; models: ModelRow[] }) {
  const save = useSaveSettings();
  const { draft, set, dirty, reset } = useDraft({ access: s.access, chosenUsers: s.chosenUsers, extraInstructions: s.extraInstructions, dataRetentionDays: s.dataRetentionDays, pageContext: s.pageContext, allowedModels: s.allowedModels });
  const def = models.find((m) => m.is_default);
  const mutate = useMutate();
  const qc = useQueryClient();
  const setDefault = async (id: string) => {
    const m = models.find((x) => x.id === id);
    if (!m) return;
    if (await mutate({ action: "agentModelSave", model: modelBody({ ...m, enabled: true, is_default: true }) }, { keepOpen: true, success: "Default model saved" })) await qc.invalidateQueries({ queryKey: settingsKey });
  };
  return (
    <>
      <Panel title="Agent" description="The agent can only be switched on after a monthly budget is set (Budgets & alerts) and the default model's API key passes its test (API keys).">
        <Toggle label="Smarty AI Agent on" checked={s.enabled} onChange={(on) => save({ enabled: on }, on ? "The agent is on" : "The agent is off")} />
        <SelectInput label="Default model" value={def?.id ?? ""} onChange={(e) => setDefault(e.target.value)} options={[["", "Choose a model"], ...models.filter((m) => m.enabled).map((m) => [m.id, `${m.label} (${m.provider})`] as [string, string])]} />
      </Panel>
      <Panel title="Who can use it">
        <SelectInput label="Access" value={draft.access} onChange={(e) => set({ access: e.target.value as Settings["access"] })} options={[["owners", "Owners only"], ["members", "Owners and members"], ["chosen", "Chosen users"]]} />
        {draft.access === "chosen" && <UserPicker value={draft.chosenUsers} onChange={(chosenUsers) => set({ chosenUsers })} />}
        <div>
          <p className="mb-2 text-sm font-medium">Models people can pick <span className="font-normal text-muted-foreground">(none ticked = every enabled model)</span></p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {models.filter((m) => m.enabled).map((m) => (
              <li key={m.id} className="flex items-center gap-2">
                <Checkbox id={`am-${m.id}`} checked={draft.allowedModels.includes(m.id)} onCheckedChange={(on) => set({ allowedModels: on ? [...draft.allowedModels, m.id] : draft.allowedModels.filter((x) => x !== m.id) })} />
                <label htmlFor={`am-${m.id}`} className="text-sm">{m.label}</label>
              </li>
            ))}
          </ul>
        </div>
        <TextAreaInput label="Extra instructions" hint="Added to the agent's instructions for every run." rows={4} value={draft.extraInstructions} onChange={(e) => set({ extraInstructions: e.target.value })} maxLength={4000} />
        <TextInput label="Keep conversations and runs for (days)" type="number" min={1} max={730} value={draft.dataRetentionDays} onChange={(e) => set({ dataRetentionDays: Number(e.target.value) })} />
        <Toggle label="Send the current page as context" hint="The assistant panel tells the agent which page is open." checked={draft.pageContext} onChange={(pageContext) => set({ pageContext })} />
        <SaveBar dirty={dirty} onReset={reset} onSave={() => save(draft)} />
      </Panel>
    </>
  );
}

function ApiKeys() {
  const qc = useQueryClient();
  const { toast } = useUI();
  const q = useQuery(agentKeyQuery);
  const [entry, setEntry] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const call = async (method: "POST" | "PATCH" | "DELETE", provider: string, key?: string) => {
    setBusy(provider);
    try {
      const r = await json<{ test?: { ok: boolean; message: string } }>("/api/agent/keys", { method, body: JSON.stringify({ provider, key }) });
      if (r.test) toast(r.test.message, r.test.ok ? "success" : "error");
      else toast("Key removed", "success");
      setEntry((e) => ({ ...e, [provider]: "" }));
      await qc.invalidateQueries({ queryKey: ["agent", "keys"] });
      await qc.invalidateQueries({ queryKey: settingsKey });
      await qc.invalidateQueries({ queryKey: ["agent", "status"] });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel title="API keys" description="Keys are encrypted at rest and never shown again: only the last four characters appear here. Every change is audited and every owner is notified.">
      {!q.data ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {q.data.map((k) => (
            <div key={k.provider} className="flex flex-col gap-3 rounded-lg border p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{k.name}</span>
                {k.last_four ? (
                  <Badge variant={k.last_test_passed ? "secondary" : "destructive"}>{k.last_test_passed ? "Working" : "Test failed"}</Badge>
                ) : (
                  <Badge variant="outline">Not set</Badge>
                )}
              </div>
              {k.last_four && (
                <p className="text-sm text-muted-foreground">
                  Key …{k.last_four}
                  {k.last_tested_at && ` · tested ${when(k.last_tested_at)}`}
                </p>
              )}
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (entry[k.provider]?.trim()) call("POST", k.provider, entry[k.provider]);
                }}
              >
                <Input type="password" autoComplete="off" placeholder={k.last_four ? "Paste a new key to replace it" : "Paste the API key"} aria-label={`${k.name} API key`} value={entry[k.provider] ?? ""} onChange={(e) => setEntry((x) => ({ ...x, [k.provider]: e.target.value }))} />
                <Button type="submit" disabled={busy === k.provider || !entry[k.provider]?.trim()}>Save</Button>
              </form>
              <div className="flex flex-wrap gap-2">
                {k.last_four && <>
                  <Button size="sm" variant="outline" disabled={busy === k.provider} onClick={() => call("PATCH", k.provider)}>Test connection</Button>
                  <Button size="sm" variant="ghost" disabled={busy === k.provider} onClick={() => call("DELETE", k.provider)}>Remove</Button>
                </>}
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

const modelBody = (m: ModelRow) => ({
  provider: m.provider,
  modelId: m.model_id,
  label: m.label,
  inputPrice: Number(m.input_price),
  cachedInputPrice: Number(m.cached_input_price),
  outputPrice: Number(m.output_price),
  reasoningPrice: m.reasoning_price == null ? null : Number(m.reasoning_price),
  contextWindow: m.context_window,
  enabled: m.enabled,
  isDefault: m.is_default,
});

function Models({ models }: { models: ModelRow[] }) {
  const [rows, setRows] = useState(models);
  const [provider, setProvider] = useState("openai");
  const { dialog, close, toast } = useUI();
  const [refreshing, setRefreshing] = useState(false);
  const keys = useQuery(agentKeyQuery);
  const keyReady = keys.data?.some((key) => key.provider === provider && key.last_test_passed) ?? false;
  const add = (modelId: string) => dialog("Configure model", (
    <DialogForm submitLabel="Add model" onSubmit={async (form) => {
      try {
        const inputPrice = toMicro(form.input);
        const cachedInputPrice = toMicro(form.cached);
        const outputPrice = toMicro(form.output);
        const reasoningPrice = form.reasoning ? toMicro(form.reasoning) : null;
        if (inputPrice === null || cachedInputPrice === null || outputPrice === null || (form.reasoning && reasoningPrice === null)) throw new Error("Enter valid prices in USD.");
        await postAction({ action: "agentModelSave", model: {
          provider, modelId, label: form.label, inputPrice, cachedInputPrice, outputPrice, reasoningPrice,
          contextWindow: Number(form.context), enabled: form.enable === "on", isDefault: false,
        } });
        await qc.invalidateQueries({ queryKey: settingsKey });
        await qc.invalidateQueries({ queryKey: ["agent", "status"] });
        close();
        toast("Model configured", "success");
      } catch (e) {
        toast((e as Error).message, "error");
      }
    }}>
      <TextInput name="label" label="Label" defaultValue={modelId} required />
      <TextInput name="context" label="Context window" type="number" min={1} max={10000000} required />
      <TextInput name="input" label="Input USD per million" type="number" min={0} step="0.000001" required />
      <TextInput name="cached" label="Cached input USD per million" type="number" min={0} step="0.000001" required />
      <TextInput name="output" label="Output USD per million" type="number" min={0} step="0.000001" required />
      <TextInput name="reasoning" label="Reasoning USD per million" type="number" min={0} step="0.000001" />
      <div className="space-y-2 sm:col-span-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="enable" defaultChecked={keyReady} disabled={!keyReady} className="size-4 accent-primary" />
          Enable in chat
        </label>
        {!keyReady && <p className="text-xs text-muted-foreground">Save and test this provider’s API key to enable the model.</p>}
      </div>
    </DialogForm>
  ));
  const refresh = async () => {
    setRefreshing(true);
    try {
      const { models: available } = await json<{ models: string[] }>(`/api/agent/keys?models=${encodeURIComponent(provider)}`);
      const configured = new Set(models.filter((model) => model.provider === provider).map((model) => model.model_id));
      dialog("Provider models", <div className="max-h-[55vh] overflow-auto">
        <SimpleTable cols={["Model ID", "Setup"]} rows={available.map((id) => [
          id, configured.has(id) ? "Configured" : <Button key={id} size="sm" variant="outline" onClick={() => add(id)}>Configure</Button>,
        ])} empty="No models are currently available." />
      </div>, { size: "lg" });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setRefreshing(false);
    }
  };
  const qc = useQueryClient();
  const update = (id: string, p: Partial<ModelRow>) => setRows((r) => r.map((m) => (m.id === id ? { ...m, ...p } : m)));
  // One Save for every changed row: the old per-row button sat off-screen at the end of a wide table.
  const changed = rows.filter((m) => JSON.stringify(m) !== JSON.stringify(models.find((x) => x.id === m.id)));
  const [saving, setSaving] = useState(false);
  const saveAll = async () => {
    setSaving(true);
    let saved = 0;
    try {
      for (const m of changed) {
        await postAction({ action: "agentModelSave", model: modelBody(m) });
        saved++;
      }
    } catch (e) {
      toast(`${changed[saved]?.label ?? "Model"}: ${(e as Error).message}`, "error");
    }
    setSaving(false);
    if (saved) {
      toast(saved === 1 ? "Model saved" : `${saved} models saved`, "success");
      await qc.invalidateQueries({ queryKey: settingsKey });
      await qc.invalidateQueries({ queryKey: ["agent", "status"] }); // the chat's model picker
    }
  };
  const price = (m: ModelRow, field: "input_price" | "cached_input_price" | "output_price" | "reasoning_price") => (
    <Input key={field} aria-label={field} inputMode="decimal" className="h-8 w-24 text-right" defaultValue={toDollars(m[field])} onBlur={(e) => update(m.id, { [field]: field === "reasoning_price" && !e.target.value ? null : String(toMicro(e.target.value) ?? 0) })} />
  );
  return (
    <Panel title="Models & prices" description="Prices are US dollars per 1 million tokens; run costs use them. Only models of providers with a working key can be the default.">
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput label="Provider" value={provider} onChange={(e) => setProvider(e.target.value)} options={[["openai", "OpenAI"], ["anthropic", "Anthropic"]]} />
        <Button variant="outline" disabled={refreshing || !keyReady} onClick={refresh}>
          {refreshing ? "Loading…" : "Browse models"}
        </Button>
        {!keyReady && <Button variant="ghost" size="sm" nativeButton={false} render={<Link href="?tab=keys" />}>Set up API key</Button>}
        <div className="ml-auto flex items-center gap-2">
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {changed.length ? `${changed.length} unsaved ${changed.length === 1 ? "change" : "changes"}` : "No unsaved changes"}
          </span>
          <Button variant="outline" disabled={!changed.length || saving} onClick={() => setRows(models)}>Discard</Button>
          <Button disabled={!changed.length || saving} onClick={saveAll}>{saving ? "Saving…" : "Save changes"}</Button>
        </div>
      </div>
      <SimpleTable
        dense
        cols={["Model", "Provider", { label: "Input", align: "right" }, { label: "Cached input", align: "right" }, { label: "Output", align: "right" }, { label: "Reasoning", align: "right" }, "Context window", "Enabled"]}
        rows={rows.map((m) => [
          <div key="l" className="flex w-48 flex-col gap-1">
            <Input aria-label={`Label for ${m.model_id}`} className="h-8" value={m.label} onChange={(e) => update(m.id, { label: e.target.value })} />
            <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground" title={m.model_id}>
              <span className="truncate">{m.model_id}</span>
              {m.is_default && <Badge variant="secondary" className="shrink-0">Default</Badge>}
            </span>
          </div>,
          m.provider,
          price(m, "input_price"),
          price(m, "cached_input_price"),
          price(m, "output_price"),
          price(m, "reasoning_price"),
          <Input key="context" aria-label={`Context window for ${m.model_id}`} className="h-8 w-28 text-right" type="number" min={1} max={10000000} value={m.context_window} onChange={(e) => update(m.id, { context_window: Number(e.target.value) })} />,
          <Switch key="e" aria-label={`${m.label} enabled`} checked={m.enabled} disabled={m.is_default} onCheckedChange={(enabled) => update(m.id, { enabled })} />,
        ])}
        empty="No models yet."
      />
    </Panel>
  );
}

function ToolsTab({ s }: { s: Settings }) {
  const save = useSaveSettings();
  const { draft, set, dirty, reset } = useDraft({ toolGroups: s.toolGroups, scheduledDocId: s.scheduledDocId, writeAccess: s.writeAccess, maxWrites: s.maxWrites, maxSteps: s.maxSteps, maxOutputTokens: s.maxOutputTokens, temperature: s.temperature });
  const g = (k: keyof Settings["toolGroups"]) => (on: boolean) => set({ toolGroups: { ...draft.toolGroups, [k]: on } });
  return (
    <Panel title="Tools & approvals" description="Every write asks for approval in the chat before it runs; that cannot be switched off. Engine rules and roles still apply.">
      <Toggle label="A · Read and analyse" hint="Reports, lookups, bank review, anomaly checks, receipts." checked={draft.toolGroups.read} onChange={g("read")} />
      <Toggle label="B · Write with approval" hint="Create, update, and delete eligible ERP records. Company roles and accounting rules apply." checked={draft.toolGroups.write} onChange={g("write")} />
      <Toggle label="C · Google Workspace" hint="Users connect their Google Workspace accounts in Agent chat." checked={draft.toolGroups.workspace} onChange={g("workspace")} />
      <Toggle label="D · Scheduled jobs" hint="Send finance summaries and budget checks to owners." checked={draft.toolGroups.scheduled} onChange={g("scheduled")} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput label="Scheduled summaries Google Doc ID" hint="Optional. Saving authorizes recurring appends with your Workspace connection. Leave empty for in-app notifications only." value={draft.scheduledDocId ?? ""} onChange={(e) => set({ scheduledDocId: e.target.value.trim() || null })} />
        <SelectInput label="Who can use write tools" value={draft.writeAccess} onChange={(e) => set({ writeAccess: e.target.value === "owners" ? "owners" : "members" })} options={[["owners", "Owners only"], ["members", "All agent users"]]} />
        <TextInput label="Max writes per run" type="number" min={0} max={10} value={draft.maxWrites} onChange={(e) => set({ maxWrites: Number(e.target.value) })} />
        <TextInput label="Max tool rounds per run" type="number" min={1} max={20} value={draft.maxSteps} onChange={(e) => set({ maxSteps: Number(e.target.value) })} />
        <TextInput label="Max output tokens" type="number" min={100} max={128000} value={draft.maxOutputTokens} onChange={(e) => set({ maxOutputTokens: Number(e.target.value) })} />
        <TextInput label="Temperature" hint="Empty = model default." type="number" min={0} max={2} step={0.1} value={draft.temperature ?? ""} onChange={(e) => set({ temperature: e.target.value === "" ? null : Number(e.target.value) })} />
      </div>
      <SaveBar dirty={dirty} onReset={reset} onSave={() => {
        const patch = { ...draft };
        if (patch.scheduledDocId === s.scheduledDocId) {
          const { scheduledDocId: _, ...rest } = patch;
          void _;
          return save(rest);
        }
        return save(patch);
      }} />
    </Panel>
  );
}

function EvaluationsTab() {
  type Result = { model: string; cases: number; score: number | null; input: number; output: number; costMicroUsd: string };
  const q = useQuery({
    queryKey: ["agent", "evaluations"],
    queryFn: () => json<{ link: string | null; created: string | null; results: Result[] }>("/api/agent/evaluations"),
  });
  return (
    <Panel title="Evaluations">
      {q.error && <InfoNote tone="warn">{q.error.message}</InfoNote>}
      {q.data?.created && <p className="text-sm text-muted-foreground">Evaluated {when(q.data.created)}</p>}
      {q.data?.link && <a href={q.data.link} target="_blank" rel="noreferrer" className="text-sm underline">Open CI run</a>}
      <SimpleTable loading={q.isLoading} cols={["Model", "Cases", "Mean score", "Input tokens", "Output tokens", "Cost"]}
        empty="No evaluation artifact has been published to this deployment." rows={(q.data?.results ?? []).map((row) => [
          row.model, row.cases, row.score == null ? "—" : `${(row.score * 100).toFixed(1)}%`, num(row.input), num(row.output), usd(row.costMicroUsd),
        ])} />
    </Panel>
  );
}

function WorkspaceTab({ s }: { s: Settings }) {
  const save = useSaveSettings();
  const { draft, set, dirty, reset } = useDraft(s.workspaceTools);
  return (
    <Panel title="Google Workspace" description="Users may need to reconnect when you enable additional services. Workspace writes follow the Agent approval settings.">
      {(["drive", "docs", "sheets", "gmail"] as const).map((key) => <Toggle key={key} label={{ drive: "Drive", docs: "Docs", sheets: "Sheets", gmail: "Gmail" }[key]} checked={draft[key]} onChange={(value) => set({ [key]: value })} />)}
      <SaveBar dirty={dirty} onReset={reset} onSave={() => save({ workspaceTools: draft })} />
      <WorkspaceConnection admin />
    </Panel>
  );
}

function GuardrailsTab({ s, models }: { s: Settings; models: ModelRow[] }) {
  const save = useSaveSettings();
  const { draft, set, dirty, reset } = useDraft(s.guardrails);
  return (
    <Panel title="Guardrails" description="Moderation of every prompt is always on (OpenAI key required). Blocked requests are logged under Incidents and use the recipients and channels in Budgets & alerts.">
      <Toggle label="Prompt-injection check" hint="A small model checks each prompt before the agent runs." checked={draft.injectionCheck} onChange={(injectionCheck) => set({ injectionCheck })} />
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectInput label="Screening model" value={draft.injectionModel} onChange={(e) => set({ injectionModel: e.target.value })} options={models.filter((model) => model.provider === "openai").map((model) => [model.model_id, model.label])} />
        <SelectInput label="Strictness" value={draft.strictness} onChange={(e) => set({ strictness: e.target.value as Settings["guardrails"]["strictness"] })} options={[["low", "Low"], ["medium", "Medium"], ["high", "High"]]} />
        <SelectInput label="When flagged" value={draft.mode} onChange={(e) => set({ mode: e.target.value as "block" | "warn" })} options={[["block", "Block the request"], ["warn", "Warn owners only"]]} />
        <TextInput label="Pause a user after N open incidents" hint="Empty = never." type="number" min={1} max={100} value={draft.autoPauseAfter ?? ""} onChange={(e) => set({ autoPauseAfter: e.target.value === "" ? null : Number(e.target.value) })} />
      </div>
      <SaveBar dirty={dirty} onReset={reset} onSave={() => save({ guardrails: draft })} />
    </Panel>
  );
}

function BudgetsTab({ s }: { s: Settings }) {
  const save = useSaveSettings();
  const init = {
    monthly: toDollars(s.monthlyBudgetMicroUsd),
    perUser: toDollars(s.perUserBudgetMicroUsd),
    thresholds: s.warningThresholds.join(", "),
    budgetMode: s.budgetMode,
    allOwners: s.alertRecipients.allOwners,
    users: s.alertRecipients.users,
    emails: s.alertRecipients.emails.join(", "),
    channels: s.alertRecipients.channels,
  };
  const { draft, set, dirty, reset } = useDraft(init);
  const channel = (c: "in-app" | "email") => (on: boolean) => set({ channels: on ? [...new Set([...draft.channels, c])] : draft.channels.filter((x) => x !== c) });
  const submit = () =>
    save({
      monthlyBudgetMicroUsd: toMicro(draft.monthly),
      perUserBudgetMicroUsd: toMicro(draft.perUser),
      warningThresholds: draft.thresholds.split(/[,\s]+/).filter(Boolean).map(Number),
      budgetMode: draft.budgetMode,
      alertRecipients: { allOwners: draft.allOwners, users: draft.users, emails: draft.emails.split(/[,\s]+/).filter(Boolean), channels: draft.channels },
    });
  return (
    <>
      <Panel title="Budgets" description="US dollars per calendar month (Pakistan time). The company budget is required before the agent can be switched on.">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput label="Monthly company budget (USD)" type="number" min={0.01} step={0.01} value={draft.monthly} onChange={(e) => set({ monthly: e.target.value })} />
          <TextInput label="Per-user monthly budget (USD)" hint="Optional." type="number" min={0.01} step={0.01} value={draft.perUser} onChange={(e) => set({ perUser: e.target.value })} />
          <TextInput label="Alert at (% of budget)" hint="Comma separated, e.g. 50, 80, 100." value={draft.thresholds} onChange={(e) => set({ thresholds: e.target.value })} />
          <SelectInput label="At 100 %" value={draft.budgetMode} onChange={(e) => set({ budgetMode: e.target.value as Settings["budgetMode"] })} options={[["hard-stop", "Stop new runs"], ["warn", "Warn only"]]} />
        </div>
      </Panel>
      <Panel title="Alert recipients" description="Budget alerts and blocked-request alerts go to these people.">
        <Toggle label="All owners" checked={draft.allOwners} onChange={(allOwners) => set({ allOwners })} />
        <div>
          <p className="mb-2 text-sm font-medium">Also these users</p>
          <UserPicker value={draft.users} onChange={(users) => set({ users })} />
        </div>
        <TextInput label="Extra email addresses" hint="Comma separated." value={draft.emails} onChange={(e) => set({ emails: e.target.value })} />
        <div className="flex flex-wrap gap-6">
          <Toggle label="In-app notification" checked={draft.channels.includes("in-app")} onChange={channel("in-app")} />
          <Toggle label="Email" checked={draft.channels.includes("email")} onChange={channel("email")} />
        </div>
        <SaveBar dirty={dirty} onReset={reset} onSave={submit} />
      </Panel>
    </>
  );
}
