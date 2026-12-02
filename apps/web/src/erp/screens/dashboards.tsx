"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, LayoutDashboard } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { DateRangeChip, FilterBar, PageHeader, resolveRange, type DateRange, printPage } from "../kit";
import { chosenWidgets, WIDGETS, type WidgetId } from "../lib/dashboard";
import { cashAt, computeKpis, expenses, lastTwelveMonths, revenue } from "../lib/kpis";
import { fmt, ledgerSum, today } from "../lib/format";
import type { ErpData } from "../lib/types";
import { reportBySlug } from "../reports/reports";
import { useUI } from "../ui/feedback";
import { formatKpi } from "./kpis";
import { ScreenFrame, WithData } from "./screen";

const REPORTS_CRUMB = { label: "Reports", href: "/app/reports" };
const prefsKey = ["preferences"] as const;
const pkr = (minor: number) => minor / 100;
const short = (v: number) => (Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)));
const money = (v: unknown) => (typeof v === "number" ? `PKR ${fmt(Math.round(v * 100))}` : String(v));

function useDashboardPrefs() {
  const qc = useQueryClient();
  const { toast } = useUI();
  const q = useQuery({
    queryKey: prefsKey,
    queryFn: async (): Promise<{ dashboardWidgets?: string[] }> => {
      const res = await fetch("/api/preferences", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load your dashboard");
      return res.json();
    },
  });
  const save = useMutation({
    mutationFn: async (dashboardWidgets: WidgetId[]) => {
      const res = await fetch("/api/preferences", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dashboardWidgets }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not save the dashboard");
      return body;
    },
    onMutate: async (dashboardWidgets) => {
      await qc.cancelQueries({ queryKey: prefsKey });
      const prev = qc.getQueryData<Record<string, unknown>>(prefsKey);
      qc.setQueryData(prefsKey, { ...(prev ?? {}), dashboardWidgets });
      return { prev };
    },
    onError: (e, _v, ctx) => {
      qc.setQueryData(prefsKey, ctx?.prev);
      toast((e as Error).message, "error");
    },
    onSuccess: (data) => qc.setQueryData(prefsKey, data),
  });
  return { loading: q.isPending, widgets: chosenWidgets(q.data?.dashboardWidgets), set: (w: WidgetId[]) => save.mutate(w) };
}

function Widget({ title, description, action, children, wide }: { title: string; description?: string; action?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-5 shadow-card ${wide ? "lg:col-span-2" : ""}`} aria-label={title}>
      <header className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        <span data-print="hide">{action}</span>
      </header>
      {children}
    </section>
  );
}

const incomeConfig = { income: { label: "Income", color: "var(--chart-1)" }, expenses: { label: "Expenses", color: "var(--chart-2)" } } satisfies ChartConfig;
const cashConfig = { cash: { label: "Cash", color: "var(--chart-2)" } } satisfies ChartConfig;
const ageConfig = { ar: { label: "Owed to you", color: "var(--chart-1)" }, ap: { label: "You owe", color: "var(--chart-5)" } } satisfies ChartConfig;

export function DashboardsScreen() {
  return <WithData resources={["ledger", "documents", "allocations", "items"]}>{(S) => <Dashboards S={S} />}</WithData>;
}

function Dashboards({ S }: { S: ErpData }) {
  const prefs = useDashboardPrefs();
  const [range, setRange] = useState<DateRange>({ preset: "thisFY" });
  const r = resolveRange(range);
  const from = r.from ?? "2000-01-01";
  const to = r.to ?? today();

  const data = useMemo(() => {
    const months = lastTwelveMonths(to);
    const kpis = computeKpis(S, { from, to });
    const top = (rows: { cells: (string | number | null)[]; kind?: string }[]) => rows.filter((x) => !x.kind && Number(x.cells[1]) > 0).slice(0, 5).map((x) => ({ name: String(x.cells[0]), value: pkr(Number(x.cells[1])) }));
    const ageing = (slug: string) => {
      const res = reportBySlug(slug)!.run(S, { from: "0000-01-01", to, party: "" });
      const pkrRows = res.rows.filter((x) => !x.kind && x.cells[1] === "PKR");
      return [2, 3, 4, 5, 6].map((i) => pkrRows.reduce((s, x) => s + Number(x.cells[i] ?? 0), 0));
    };
    const ar = ageing("ar-ageing-summary");
    const ap = ageing("ap-ageing-summary");
    return {
      headline: ["cash", "net_profit", "runway", "overdue_share"].map((id) => kpis.find((k) => k.id === id)!),
      incomeExpenses: months.map((m) => ({ month: m.label, income: pkr(revenue(S, m)), expenses: pkr(expenses(S, m)) })),
      cash: months.map((m) => ({ month: m.label, cash: pkr(cashAt(S, m.to)) })),
      customers: top(reportBySlug("sales-by-customer-summary")!.run(S, { from, to, party: "" }).rows),
      spend: S.accounts
        .filter((a) => a.type === "Expense")
        .map((a) => ({ name: a.name, value: pkr(ledgerSum(S, a.id, to, from)) }))
        .filter((x) => x.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, 5),
      ageing: ["Current", "1–30", "31–60", "61–90", "90+"].map((bucket, i) => ({ bucket, ar: pkr(ar[i]), ap: pkr(ap[i]) })),
    };
  }, [S, from, to]);

  const render: Record<WidgetId, () => ReactNode> = {
    headline: () => (
      <Widget title="Headline figures" description="For the selected period." wide>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {data.headline.map((k) => (
            <Link key={k.id} href={k.path} className="rounded-lg border p-3 hover:bg-muted/50">
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="text-lg font-bold tabular-nums">{formatKpi(k, k.value)}</p>
            </Link>
          ))}
        </div>
      </Widget>
    ),
    "income-expenses": () => (
      <Widget title="Income and expenses" description="Last 12 months" action={<Link href="/app/reports/profit-and-loss-by-month" className="text-xs font-medium text-brand-dark hover:underline">Report</Link>}>
        <ChartContainer config={incomeConfig} className="aspect-auto h-60 w-full">
          <BarChart data={data.incomeExpenses}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={44} fontSize={11} />
            <ChartTooltip content={<ChartTooltipContent formatter={(v, n) => `${incomeConfig[n as keyof typeof incomeConfig]?.label ?? n}: ${money(v)}`} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="income" fill="var(--color-income)" radius={[4, 4, 0, 0]} maxBarSize={16} />
            <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[4, 4, 0, 0]} maxBarSize={16} />
          </BarChart>
        </ChartContainer>
      </Widget>
    ),
    "cash-trend": () => (
      <Widget title="Cash balance" description="Bank balance at each month end" action={<Link href="/app/reports/cash-movement" className="text-xs font-medium text-brand-dark hover:underline">Report</Link>}>
        <ChartContainer config={cashConfig} className="aspect-auto h-60 w-full">
          <LineChart data={data.cash}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={44} fontSize={11} />
            <ChartTooltip content={<ChartTooltipContent formatter={(v) => money(v)} />} />
            <Line dataKey="cash" type="monotone" stroke="var(--color-cash)" strokeWidth={2} dot={false} />
          </LineChart>
        </ChartContainer>
      </Widget>
    ),
    "top-customers": () => <TopList title="Top customers" description="Income in the selected period" rows={data.customers} link="/app/reports/sales-by-customer-summary" />,
    "top-expenses": () => <TopList title="Top expenses" description="Expense accounts in the selected period" rows={data.spend} link="/app/reports/profit-and-loss" />,
    ageing: () => (
      <Widget title="Receivables and payables" description="PKR balances by age, as of the period end" action={<Link href="/app/reports/ar-ageing-summary" className="text-xs font-medium text-brand-dark hover:underline">Report</Link>}>
        <ChartContainer config={ageConfig} className="aspect-auto h-60 w-full">
          <BarChart data={data.ageing}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="bucket" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={44} fontSize={11} />
            <ChartTooltip content={<ChartTooltipContent formatter={(v, n) => `${ageConfig[n as keyof typeof ageConfig]?.label ?? n}: ${money(v)}`} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="ar" fill="var(--color-ar)" radius={3} />
            <Bar dataKey="ap" fill="var(--color-ap)" radius={3} />
          </BarChart>
        </ChartContainer>
      </Widget>
    ),
  };

  const move = (id: WidgetId, dir: -1 | 1) => {
    const list = [...prefs.widgets];
    const i = list.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    prefs.set(list);
  };

  return (
    <ScreenFrame wide>
      <PageHeader
        crumbs={[REPORTS_CRUMB, { label: "Dashboards" }]}
        title="Dashboard"
        description="Your business at a glance. Choose the widgets and their order; the layout is saved for you."
        actions={
          <Popover>
            <PopoverTrigger render={<Button variant="outline" size="lg" />}>
              <LayoutDashboard aria-hidden /> Customise
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80">
              <ul className="flex flex-col gap-2">
                {[...prefs.widgets, ...WIDGETS.map((w) => w.id).filter((id) => !prefs.widgets.includes(id))].map((id) => {
                  const w = WIDGETS.find((x) => x.id === id)!;
                  const on = prefs.widgets.includes(id);
                  return (
                    <li key={id} className="flex items-center gap-2 text-sm">
                      <Checkbox aria-label={`Show ${w.label}`} checked={on} onCheckedChange={(v) => prefs.set(v ? [...prefs.widgets, id] : prefs.widgets.filter((x) => x !== id))} />
                      <span className="flex-1">{w.label}</span>
                      {on && (
                        <>
                          <Button variant="ghost" size="icon-sm" aria-label={`Move ${w.label} up`} onClick={() => move(id, -1)}>
                            <ArrowUp aria-hidden />
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label={`Move ${w.label} down`} onClick={() => move(id, 1)}>
                            <ArrowDown aria-hidden />
                          </Button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </PopoverContent>
          </Popover>
        }
      />
      <FilterBar onPrint={printPage}>
        <DateRangeChip value={range} onChange={setRange} />
      </FilterBar>
      {prefs.loading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72 rounded-xl" />)}
        </div>
      ) : prefs.widgets.length ? (
        <div className="grid gap-4 lg:grid-cols-2" data-print-grid>{prefs.widgets.map((id) => <div key={id} className={id === "headline" ? "lg:col-span-2 print:col-span-2" : "min-w-0"}>{render[id]()}</div>)}</div>
      ) : (
        <p className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">All widgets are hidden. Use Customise to add some.</p>
      )}
    </ScreenFrame>
  );
}

/** Ranked list with share bars (Stitch "Top customers"); amounts are exact, the bar is relative to the largest row. */
function TopList({ title, description, rows, link }: { title: string; description: string; rows: { name: string; value: number }[]; link: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const total = rows.reduce((t, r) => t + r.value, 0);
  return (
    <Widget title={title} description={description} action={<Link href={link} className="text-xs font-medium text-brand-dark hover:underline">Report</Link>}>
      {rows.length ? (
        <ol className="flex flex-col gap-3.5 py-1">
          {rows.map((r, i) => (
            <li key={r.name} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">
                  <span className="mr-2 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                  {r.name}
                </span>
                <span className="shrink-0 font-mono text-[13px] tabular-nums">
                  {money(r.value)} <span className="text-muted-foreground">({total ? Math.round((r.value / total) * 100) : 0}%)</span>
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div className={i === 0 ? "h-full rounded-full bg-primary" : "h-full rounded-full bg-primary/45"} style={{ width: `${(r.value / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="py-16 text-center text-sm text-muted-foreground">Nothing posted in this period.</p>
      )}
    </Widget>
  );
}
