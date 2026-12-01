"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Landmark, PiggyBank, Plus, Receipt, TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { fmt, money } from "../lib/format";
import { PageHeader } from "../kit";
import { InfoNote } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";
import { useUI } from "../ui/feedback";
import { initialsOf, NewCompanyForm, switchCompany, useCompanies } from "../shell/company-switcher";
import { ScreenFrame } from "./screen";

type Figures = {
  id: string;
  name: string;
  revenue: number;
  expenses: number;
  profit: number;
  cash: number;
  receivables: number;
  payables: number;
  documents: number;
  months: { month: string; revenue: number; expenses: number }[];
  error?: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1] + " " + m.slice(2, 4);
const short = (v: number) => {
  const n = v / 100;
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(0) + "K";
  return String(Math.round(n));
};
/** PKR 84.60M style figures (Stitch). Money is in minor units. */
const compact = (v: number) => {
  const n = v / 100;
  const a = Math.abs(n);
  const s = a >= 1e6 ? (n / 1e6).toFixed(2) + "M" : a >= 1e3 ? (n / 1e3).toFixed(1) + "K" : n.toFixed(0);
  return "PKR " + s;
};
const PALETTE = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

/** /app/companies — the CEO's combined dashboard across every company, with a switcher into each. */
export function CompaniesScreen() {
  const info = useCompanies();
  const { dialog, toast } = useUI();
  const q = useQuery({
    queryKey: ["companies", "overview"],
    queryFn: async (): Promise<{ from: string; companies: Figures[] }> => {
      const res = await fetch("/api/companies/overview", { cache: "no-store" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not load the overview");
      return res.json();
    },
  });
  const isCeo = info.data?.globalRole === "ceo";
  const list = q.data?.companies ?? [];
  const total = (k: keyof Pick<Figures, "revenue" | "expenses" | "profit" | "cash" | "receivables" | "payables">) => list.reduce((s, c) => s + c[k], 0);
  const months = list[0]?.months.map((m) => m.month) ?? [];
  const chartData = months.map((m) => {
    const row: Record<string, number | string> = { month: monthLabel(m) };
    for (const c of list) row[c.id] = c.months.find((x) => x.month === m)?.revenue ?? 0;
    return row;
  });
  const chartConfig: ChartConfig = Object.fromEntries(list.map((c, i) => [c.id, { label: c.name, color: PALETTE[i % PALETTE.length] }]));

  const kpis = [
    { label: "Total revenue", value: total("revenue"), sub: `${list.length} companies combined`, Icon: TrendingUp, tone: "bg-accent text-primary" },
    { label: "Total expenses", value: total("expenses"), sub: "Operating and direct costs", Icon: Receipt, tone: "bg-warning-soft text-warning" },
    { label: "Net profit", value: total("profit"), sub: total("revenue") ? `${((total("profit") / total("revenue")) * 100).toFixed(1)}% margin` : "No revenue yet", Icon: PiggyBank, tone: "bg-success-soft text-success", accent: true },
    { label: "Cash in bank", value: total("cash"), sub: "All bank accounts, today", Icon: Landmark, tone: "bg-accent text-primary" },
    { label: "Receivables", value: total("receivables"), sub: "Customers owe you", Icon: ArrowDownLeft, tone: "bg-success-soft text-success" },
    { label: "Payables", value: total("payables"), sub: "You owe suppliers", Icon: ArrowUpRight, tone: "bg-danger-soft text-destructive" },
  ];

  return (
    <ScreenFrame wide>
      <PageHeader
        crumbs={[{ label: "Companies" }]}
        title="Group financial overview"
        description={
          q.data
            ? `Consolidated performance across ${list.length} ${list.length === 1 ? "company" : "companies"} · financial year from ${new Date(q.data.from).toLocaleDateString("en-GB", { dateStyle: "medium" })} · PKR`
            : "Consolidated performance across your companies"
        }
        primary={
          isCeo ? (
            <Button size="lg" onClick={() => dialog("New company", <NewCompanyForm />, { size: "sm" })}>
              <Plus aria-hidden /> Add company
            </Button>
          ) : undefined
        }
      />
      {q.error && <InfoNote tone="warn">{(q.error as Error).message}</InfoNote>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {kpis.map((k) => (
          <Card key={k.label} className="gap-0 py-5">
            <CardContent className="flex items-start justify-between gap-3 px-5">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-muted-foreground">{k.label}</p>
                {q.isPending ? (
                  <Skeleton className="mt-2 h-8 w-36" />
                ) : (
                  <p className={cn("mt-1.5 text-[26px] leading-tight font-bold tracking-tight tabular-nums", k.accent && "text-success", k.value < 0 && "text-destructive")}>{compact(k.value)}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">{k.sub}</p>
              </div>
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", k.tone)} aria-hidden>
                <k.Icon className="size-5" />
              </span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg">Monthly revenue by company</CardTitle>
            <CardDescription>Last 6 months, stacked, in PKR</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {q.isPending ? (
            <Skeleton className="h-72" />
          ) : (
            <ChartContainer config={chartConfig} className="aspect-auto h-72 w-full">
              <BarChart data={chartData} barCategoryGap="28%">
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={48} fontSize={12} />
                <ChartTooltip content={<ChartTooltipContent formatter={(v, n) => `${chartConfig[n as string]?.label ?? n}: ${money(Number(v))}`} />} />
                <ChartLegend content={<ChartLegendContent />} />
                {list.map((c, i) => (
                  <Bar key={c.id} dataKey={c.id} stackId="r" fill={`var(--color-${c.id})`} radius={i === list.length - 1 ? [6, 6, 0, 0] : 0} />
                ))}
              </BarChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">Your companies</h2>
          <span className="text-sm text-muted-foreground">Open a company to work in its books</span>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {(q.isPending ? Array.from({ length: 4 }, () => null) : list).map((c, i) =>
            c ? (
              <Card key={c.id} className="gap-0 py-0 transition-shadow hover:shadow-md">
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex items-start gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white" style={{ background: PALETTE[i % PALETTE.length] }}>
                      {initialsOf(c.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-semibold">{c.name}</p>
                      <p className="text-xs text-muted-foreground">{c.error ? "Could not read this company" : `${c.documents} transactions`}</p>
                    </div>
                    <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", c.error ? "bg-danger-soft text-destructive" : c.profit >= 0 ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}>
                      {c.error ? "Error" : c.profit >= 0 ? "Healthy" : "Review"}
                    </span>
                  </div>
                  <dl className="grid grid-cols-3 gap-3 border-t pt-4">
                    {(
                      [
                        ["Revenue", c.revenue, ""],
                        ["Net profit", c.profit, c.profit >= 0 ? "text-success" : "text-destructive"],
                        ["Cash", c.cash, ""],
                      ] as const
                    ).map(([l, v, cls]) => (
                      <div key={l} className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{l}</dt>
                        <dd className={cn("mt-0.5 truncate text-base font-bold tabular-nums", cls)}>{compact(v)}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground">
                      Owed by customers {compact(c.receivables)} · to suppliers {compact(c.payables)}
                    </span>
                    <Button variant="secondary" className="bg-accent text-primary hover:bg-accent/70" onClick={() => switchCompany(c.id).catch((e) => toast((e as Error).message, "error"))}>
                      Open <ArrowRight aria-hidden />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Skeleton key={i} className="h-52 rounded-xl" />
            ),
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Side by side</h2>
        <SimpleTable
          loading={q.isPending}
          cols={["Company", "Revenue", "Expenses", "Net profit", "Cash", "Receivables", "Payables"]}
          rows={list.map((c) => [c.name, fmt(c.revenue), fmt(c.expenses), fmt(c.profit), fmt(c.cash), fmt(c.receivables), fmt(c.payables)])}
          empty={isCeo ? "No companies yet. Add the first one." : "No companies."}
        />
      </section>
    </ScreenFrame>
  );
}
