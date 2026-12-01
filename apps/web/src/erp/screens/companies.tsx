"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Plus } from "lucide-react";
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
import { NewCompanyForm, switchCompany, useCompanies } from "../shell/company-switcher";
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

  return (
    <ScreenFrame wide>
      <PageHeader
        crumbs={[{ label: "Companies" }]}
        title="All companies"
        description={q.data ? `Financial year to date from ${new Date(q.data.from).toLocaleDateString("en-GB", { dateStyle: "medium" })} · balances today · PKR` : undefined}
        primary={
          isCeo ? (
            <Button size="lg" onClick={() => dialog("New company", <NewCompanyForm />, { size: "sm" })}>
              <Plus aria-hidden /> New company
            </Button>
          ) : undefined
        }
      />
      {q.error && <InfoNote tone="warn">{(q.error as Error).message}</InfoNote>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {(
          [
            ["Revenue", total("revenue")],
            ["Expenses", total("expenses")],
            ["Net profit", total("profit")],
            ["Cash in bank", total("cash")],
            ["Customers owe", total("receivables")],
            ["You owe suppliers", total("payables")],
          ] as const
        ).map(([label, v]) => (
          <Card key={label} className="gap-1 py-4">
            <CardHeader className="px-4">
              <CardDescription>{label}</CardDescription>
            </CardHeader>
            <CardContent className="px-4">
              {q.isPending ? <Skeleton className="h-7 w-28" /> : <p className={cn("text-xl font-bold tabular-nums", v < 0 && "text-destructive")}>{fmt(v)}</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
        <Card>
          <CardHeader>
            <CardTitle>Revenue by company</CardTitle>
            <CardDescription>Last 6 months</CardDescription>
          </CardHeader>
          <CardContent>
            {q.isPending ? (
              <Skeleton className="h-60" />
            ) : (
              <ChartContainer config={chartConfig} className="aspect-auto h-60 w-full">
                <BarChart data={chartData}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={44} fontSize={11} />
                  <ChartTooltip content={<ChartTooltipContent formatter={(v, n) => `${chartConfig[n as string]?.label ?? n}: ${money(Number(v))}`} />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  {list.map((c) => (
                    <Bar key={c.id} dataKey={c.id} stackId="r" fill={`var(--color-${c.id})`} />
                  ))}
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
        <div className="grid gap-4 sm:grid-cols-2">
          {(q.isPending ? Array.from({ length: 4 }, () => null) : list).map((c, i) =>
            c ? (
              <Card key={c.id} className="gap-3">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} aria-hidden />
                    {c.name}
                  </CardTitle>
                  <CardDescription>{c.error ? "Could not read this company" : `${c.documents} transactions`}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                    <dt className="text-muted-foreground">Revenue</dt>
                    <dd className="text-right tabular-nums">{fmt(c.revenue)}</dd>
                    <dt className="text-muted-foreground">Net profit</dt>
                    <dd className={cn("text-right font-semibold tabular-nums", c.profit < 0 && "text-destructive")}>{fmt(c.profit)}</dd>
                    <dt className="text-muted-foreground">Cash</dt>
                    <dd className="text-right tabular-nums">{fmt(c.cash)}</dd>
                  </dl>
                  <Button variant="outline" className="self-start" onClick={() => switchCompany(c.id).catch((e) => toast((e as Error).message, "error"))}>
                    Open <ArrowRight aria-hidden />
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <Skeleton key={i} className="h-48 rounded-xl" />
            ),
          )}
        </div>
      </div>

      <SimpleTable
        loading={q.isPending}
        cols={["Company", "Revenue", "Expenses", "Net profit", "Cash", "Receivables", "Payables"]}
        rows={list.map((c) => [c.name, fmt(c.revenue), fmt(c.expenses), fmt(c.profit), fmt(c.cash), fmt(c.receivables), fmt(c.payables)])}
        empty={isCeo ? "No companies yet. Create the first one." : "No companies."}
      />
    </ScreenFrame>
  );
}
