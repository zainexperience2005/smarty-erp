"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, FilterBar, printPage } from "../kit";
import { DialogForm, SelectInput, TextInput } from "../kit/fields";
import { firstShortfall, forecast, type ForecastSource, type ForecastWeek, type PlanItem } from "../lib/cash-forecast";
import { cashAt, lastTwelveMonths } from "../lib/kpis";
import { fmt, today } from "../lib/format";
import type { ErpData } from "../lib/types";
import { ConfirmAction } from "../dialogs/admin";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const REPORTS_CRUMB = { label: "Reports", href: "/app/reports" };
const WEEKS = 13;
const pkr = (minor: number) => minor / 100;
const short = (v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)));
const money = (v: unknown) => (typeof v === "number" ? `PKR ${fmt(Math.round(v * 100))}` : String(v));
const dayMonth = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const SOURCES: { id: ForecastSource; label: string }[] = [
  { id: "invoices", label: "Open invoices" },
  { id: "bills", label: "Unpaid bills" },
  { id: "recurring", label: "Recurring transactions" },
  { id: "planned", label: "Planned items" },
];

function PlanItemForm({ item }: { item?: PlanItem }) {
  const mutate = useMutate();
  const [repeat, setRepeat] = useState(item?.repeat ?? "none");
  return (
    <DialogForm
      submitLabel="Save"
      onSubmit={(v) => mutate({ ...v, action: "saveCashPlanItem", id: item?.id, until: v.until || null }, { success: item ? "Planned item updated" : "Planned item added" })}
    >
      <TextInput label="Description" name="description" required maxLength={120} defaultValue={item?.description} autoFocus className="sm:col-span-2" placeholder="e.g. Publisher advance, salaries" />
      <SelectInput label="Type" name="direction" options={[["in", "Money in"], ["out", "Money out"]]} defaultValue={item?.direction ?? "out"} />
      <TextInput label="Amount (PKR)" name="amount" type="number" min="0.01" step="0.01" required defaultValue={item ? (item.amount / 100).toFixed(2) : ""} />
      <TextInput label="Date" name="date" type="date" required defaultValue={item?.date ?? today()} />
      <SelectInput label="Repeats" name="repeat" options={[["none", "Once"], ["weekly", "Every week"], ["monthly", "Every month"]]} value={repeat} onChange={(e) => setRepeat(e.target.value as PlanItem["repeat"])} />
      {repeat !== "none" && <TextInput label="Until (optional)" name="until" type="date" defaultValue={item?.until ?? ""} />}
    </DialogForm>
  );
}

export function CashFlowScreen() {
  return <WithData resources={["ledger", "documents", "allocations", "recurring", "cashPlan"]}>{(S) => <CashFlow S={S} />}</WithData>;
}

const overviewConfig = { in: { label: "Money in", color: "var(--chart-3)" }, out: { label: "Money out", color: "var(--chart-1)" } } satisfies ChartConfig;
const balanceConfig = { balance: { label: "Cash", color: "var(--chart-2)" } } satisfies ChartConfig;

function CashFlow({ S }: { S: ErpData }) {
  const { dialog } = useUI();
  const [tab, setTab] = useState<"overview" | "planner">("planner");
  return (
    <ScreenFrame wide>
      <PageHeader
        crumbs={[REPORTS_CRUMB, { label: "Cash flow" }]}
        title="Cash flow & 13-week planner"
        description="Where your cash has been, and projected money in, money out and weekly closing cash across your PKR bank accounts."
        primary={
          <Button size="lg" onClick={() => dialog("Add planned item", <PlanItemForm />, { size: "md" })}>
            <Plus aria-hidden /> Add planned item
          </Button>
        }
      />
      <FilterBar onPrint={printPage} />
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList variant="line">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="planner">Planner</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "overview" ? <Overview S={S} /> : <Planner S={S} />}
    </ScreenFrame>
  );
}

function Overview({ S }: { S: ErpData }) {
  const data = useMemo(() => {
    const banks = new Set(S.accounts.filter((a) => a.type === "Bank").map((a) => a.id));
    return lastTwelveMonths(today()).map((m) => {
      const ls = S.ledger.filter((l) => banks.has(l.account) && l.date >= m.from && l.date <= m.to);
      return { month: m.label, in: pkr(ls.reduce((s, l) => s + l.debit, 0)), out: pkr(ls.reduce((s, l) => s + l.credit, 0)), balance: pkr(cashAt(S, m.to)) };
    });
  }, [S]);
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-print-grid>
      <section className="flex flex-col gap-1 rounded-xl border bg-card p-5 shadow-card lg:col-span-2">
        <p className="text-sm text-muted-foreground">Cash in bank today</p>
        <p className="text-3xl font-bold tabular-nums">PKR {fmt(cashAt(S, today()))}</p>
        <Link href="/app/banking" className="text-xs font-medium text-brand-dark hover:underline">
          Bank transactions
        </Link>
      </section>
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-card" aria-label="Money in and out">
        <h2 className="font-semibold">Money in and out</h2>
        <ChartContainer config={overviewConfig} className="aspect-auto h-64 w-full">
          <BarChart data={data}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={44} fontSize={11} />
            <ChartTooltip content={<ChartTooltipContent formatter={(v, n) => `${overviewConfig[n as keyof typeof overviewConfig]?.label ?? n}: ${money(v)}`} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="in" fill="var(--color-in)" radius={3} />
            <Bar dataKey="out" fill="var(--color-out)" radius={3} />
          </BarChart>
        </ChartContainer>
      </section>
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-card" aria-label="Cash balance">
        <h2 className="font-semibold">Cash balance at month end</h2>
        <ChartContainer config={balanceConfig} className="aspect-auto h-64 w-full">
          <AreaChart data={data}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={44} fontSize={11} />
            <ChartTooltip content={<ChartTooltipContent formatter={(v) => money(v)} />} />
            <Area dataKey="balance" type="monotone" stroke="var(--color-balance)" fill="var(--color-balance)" fillOpacity={0.15} strokeWidth={2} />
          </AreaChart>
        </ChartContainer>
      </section>
    </div>
  );
}

const plannerConfig = {
  in: { label: "Money in", color: "var(--brand-teal)" },
  out: { label: "Money out", color: "var(--muted-foreground)" },
  closing: { label: "Closing balance", color: "var(--primary)" },
} satisfies ChartConfig;
/** Whole rupees for the week grid (the forecast is an estimate; exact amounts are in each document). */
const rupees = (minor: number) => Math.round(minor / 100).toLocaleString("en-PK");

function Planner({ S }: { S: ErpData }) {
  const { dialog } = useUI();
  const [include, setInclude] = useState<ForecastSource[]>(SOURCES.map((s) => s.id));
  const [openWeek, setOpenWeek] = useState<string | null>(null);
  const weeks = useMemo(() => forecast(S, today(), WEEKS, S.recurring, S.cashPlan, include), [S, include]);
  const short_ = firstShortfall(weeks);
  const shortIndex = short_ ? weeks.indexOf(short_) : -1;
  const chart = weeks.map((w, i) => ({ week: `W${i + 1}`, label: `${dayMonth(w.start)} – ${dayMonth(w.end)}`, in: pkr(w.in), out: pkr(w.out), closing: pkr(w.closing) }));
  const canChange = (p: PlanItem & { creator?: string }) => p.creator === S.currentUser.id || S.currentUser.isOwner;
  const selected = weeks.find((w) => w.start === openWeek);
  const bySource = (w: ForecastWeek, src: ForecastSource) => w.events.filter((e) => e.source === src).reduce((t, e) => t + e.amount, 0);
  const LINES: { source: ForecastSource; label: string; tone: "in" | "out" }[] = [
    { source: "invoices", label: "+ Open invoices", tone: "in" },
    { source: "bills", label: "− Unpaid bills", tone: "out" },
    { source: "recurring", label: "± Recurring", tone: "out" },
    { source: "planned", label: "± Planned items", tone: "out" },
  ];
  const lines = LINES.filter((l) => include.includes(l.source)).map((l) => ({ ...l, value: (w: ForecastWeek) => bySource(w, l.source) }));
  return (
    <div className="flex flex-col gap-4">
      {short_ ? (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-danger-soft p-4 text-sm">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-foreground">
              Projected cash shortfall in week {shortIndex + 1} ({dayMonth(short_.start)} – {dayMonth(short_.end)})
            </p>
            <p className="text-muted-foreground">
              Closing balance drops to <span className="font-mono font-semibold text-destructive">PKR {rupees(short_.closing)}</span>. Chase open invoices, move bills or add expected money in below.
            </p>
          </div>
          <Button variant="outline" size="sm" className="shrink-0 bg-card" onClick={() => setOpenWeek(short_.start)} data-print="hide">
            Show week {shortIndex + 1}
          </Button>
        </div>
      ) : (
        <p className="rounded-xl border border-success/20 bg-success-soft/50 p-3 text-sm text-success">Cash stays above zero for the next {WEEKS} weeks with the items included below.</p>
      )}

      <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-5 shadow-card" aria-label="Forecast">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">{WEEKS}-week cash projection</h2>
            <p className="text-xs text-muted-foreground">
              Opening cash: PKR {rupees(weeks[0]?.opening ?? 0)} · PKR bank accounts · overdue items fall in week 1
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1" data-print="hide" role="group" aria-label="Included in the forecast">
            {SOURCES.map((s) => (
              <label key={s.id} className="flex items-center gap-1.5 text-xs font-medium">
                <Checkbox checked={include.includes(s.id)} onCheckedChange={(on) => setInclude((c) => (on ? [...c, s.id] : c.filter((x) => x !== s.id)))} />
                {s.label}
              </label>
            ))}
          </div>
        </header>
        <ChartContainer config={plannerConfig} className="aspect-auto h-64 w-full">
          <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="week" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={48} fontSize={11} />
            <ReferenceLine y={0} stroke="var(--destructive)" strokeDasharray="4 4" />
            <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => (p?.[0]?.payload as { label?: string } | undefined)?.label ?? ""} formatter={(v, n) => `${plannerConfig[n as keyof typeof plannerConfig]?.label ?? n}: ${money(v)}`} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="in" fill="var(--color-in)" radius={[3, 3, 0, 0]} maxBarSize={18} />
            <Bar dataKey="out" fill="var(--color-out)" fillOpacity={0.55} radius={[3, 3, 0, 0]} maxBarSize={18}>
              {chart.map((_, i) => (
                <Cell key={i} fill={i === shortIndex ? "var(--destructive)" : "var(--color-out)"} fillOpacity={i === shortIndex ? 1 : 0.55} />
              ))}
            </Bar>
            <Line dataKey="closing" type="linear" stroke="var(--color-closing)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ChartContainer>
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-card print-landscape" aria-label="Week by week">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5">
          <h2 className="font-semibold">{WEEKS}-week planner (PKR)</h2>
          <p className="text-xs text-muted-foreground" data-print="hide">Select a week to see what is in it</p>
        </header>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="sticky left-0 z-[1] h-10 min-w-40 bg-muted text-xs font-semibold text-muted-foreground">Line item</TableHead>
              {weeks.map((w, i) => (
                <TableHead key={w.start} className={cn("h-10 text-right text-xs font-semibold whitespace-nowrap", i === shortIndex ? "text-destructive" : "text-muted-foreground")}>
                  <button type="button" className={cn("rounded px-1 hover:underline", openWeek === w.start && "bg-accent text-accent-foreground")} onClick={() => setOpenWeek(openWeek === w.start ? null : w.start)} aria-pressed={openWeek === w.start}>
                    W{i + 1} ({dayMonth(w.start)})
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="sticky left-0 z-[1] bg-card py-2.5 font-medium">Opening cash</TableCell>
              {weeks.map((w) => (
                <TableCell key={w.start} className={cn("py-2.5 text-right font-mono text-[13px] tabular-nums", w.opening < 0 && "text-destructive")}>{rupees(w.opening)}</TableCell>
              ))}
            </TableRow>
            {lines.map((l) => (
              <TableRow key={l.label}>
                <TableCell className={cn("sticky left-0 z-[1] bg-card py-2.5 text-sm", l.tone === "in" ? "text-success" : "text-muted-foreground")}>{l.label}</TableCell>
                {weeks.map((w) => {
                  const v = l.value(w);
                  return (
                    <TableCell key={w.start} className={cn("py-2.5 text-right font-mono text-[13px] tabular-nums", v > 0 ? "text-success" : v < 0 ? "text-foreground" : "text-muted-foreground/60")}>
                      {v ? rupees(v) : "–"}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow data-total className="bg-muted/50 font-semibold hover:bg-muted/50">
              <TableCell className="sticky left-0 z-[1] bg-muted py-3">Closing cash</TableCell>
              {weeks.map((w, i) => (
                <TableCell key={w.start} className={cn("py-3 text-right font-mono text-[13px] tabular-nums", w.closing < 0 ? "bg-danger-soft text-destructive" : i === shortIndex + 1 && shortIndex >= 0 ? "text-warning" : "")}>
                  {rupees(w.closing)}
                </TableCell>
              ))}
            </TableRow>
          </TableFooter>
        </Table>
        {selected && (
          <div className="border-t bg-muted/20 px-5 py-4" data-print="hide">
            <h3 className="mb-2 text-sm font-semibold">
              Week {weeks.indexOf(selected) + 1}: {dayMonth(selected.start)} – {dayMonth(selected.end)}
            </h3>
            {selected.events.length ? (
              <ul className="divide-y rounded-lg border bg-card text-sm">
                {selected.events.map((e, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <span className="w-16 text-muted-foreground">{dayMonth(e.date)}</span>
                    <span className="min-w-0 flex-1 truncate">{e.path ? <Link href={e.path} className="text-brand-dark hover:underline">{e.label}</Link> : e.label}</span>
                    <span className="text-xs text-muted-foreground">{SOURCES.find((s) => s.id === e.source)?.label}</span>
                    <span className={cn("w-32 text-right font-mono tabular-nums", e.amount > 0 ? "text-success" : "text-foreground")}>
                      {e.amount > 0 ? "+" : "−"}
                      {fmt(Math.abs(e.amount))}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing expected in this week.</p>
            )}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-card" aria-label="Planned items">
        <header className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Planned items</h2>
            <p className="text-xs text-muted-foreground">Expected money in or out that is not in the books yet. Shared with everyone in the company.</p>
          </div>
          <Button variant="outline" onClick={() => dialog("Add planned item", <PlanItemForm />, { size: "md" })}>
            <Plus data-icon="inline-start" /> Add item
          </Button>
        </header>
        {S.cashPlan.length ? (
          <ul className="divide-y rounded-lg border">
            {S.cashPlan.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{p.description}</span>
                <span className="text-muted-foreground">
                  {dayMonth(p.date)}
                  {p.repeat !== "none" ? ` · every ${p.repeat === "weekly" ? "week" : "month"}${p.until ? ` until ${dayMonth(p.until)}` : ""}` : ""}
                </span>
                <span className={`tabular-nums ${p.direction === "in" ? "" : "text-destructive"}`}>
                  {p.direction === "in" ? "+" : "−"}PKR {fmt(p.amount)}
                </span>
                {canChange(p) && (
                  <span className="flex gap-1">
                    <Button variant="ghost" size="sm" onClick={() => dialog("Edit planned item", <PlanItemForm item={p} />, { size: "md" })}>
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => dialog("Delete planned item", <ConfirmAction destructive text={<p>Delete “{p.description}”?</p>} action={{ action: "deleteCashPlanItem", id: p.id }} label="Delete" success="Planned item deleted" />, { size: "sm" })}>
                      Delete
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No planned items yet. Add expected payments such as salaries, rent or a publisher advance.</p>
        )}
      </section>
    </div>
  );
}
