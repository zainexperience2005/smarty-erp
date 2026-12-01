"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CircleHelp } from "lucide-react";
import { Line, LineChart, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DateRangeChip, FilterBar, PageHeader, resolveRange, type DateRange, printPage } from "../kit";
import { change, computeKpis, type Kpi } from "../lib/kpis";
import { fmt, today } from "../lib/format";
import type { ErpData } from "../lib/types";
import { ScreenFrame, WithData } from "./screen";

const REPORTS_CRUMB = { label: "Reports", href: "/app/reports" };

/** A KPI value for display ("PKR 1,250.00", "12.5%", "1.42", "36 days", "4.2 months"). */
export function formatKpi(k: Pick<Kpi, "format">, v: number | null) {
  if (v === null || !Number.isFinite(v)) return "—";
  switch (k.format) {
    case "money":
      return `PKR ${fmt(v)}`;
    case "percent":
      return `${(v * 100).toFixed(1)}%`;
    case "ratio":
      return v.toFixed(2);
    case "days":
      return `${Math.round(v)} days`;
    case "months":
      return `${v.toFixed(1)} months`;
  }
}

function changeLabel(k: Kpi) {
  const c = change(k);
  if (c === null || c === 0) return null;
  const up = c > 0;
  const text =
    k.format === "money" ? `${up ? "+" : "−"}${Math.abs(c * 100).toFixed(1)}%` : k.format === "percent" ? `${up ? "+" : "−"}${Math.abs(c * 100).toFixed(1)} pts` : k.format === "days" ? `${up ? "+" : "−"}${Math.abs(Math.round(c))} days` : `${up ? "+" : "−"}${Math.abs(c).toFixed(k.format === "months" ? 1 : 2)}`;
  return { text, good: up === k.higherIsBetter };
}

const trendConfig = { value: { label: "Value", color: "var(--chart-1)" } } satisfies ChartConfig;

function KpiCard({ k }: { k: Kpi }) {
  const delta = changeLabel(k);
  const data = k.trend.map((t) => ({ month: t.month, value: t.value === null ? null : k.format === "money" ? t.value / 100 : t.value }));
  return (
    <article className="flex flex-col gap-2 rounded-xl border bg-card p-4">
      <header className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">{k.label}</h2>
        <Tooltip>
          <TooltipTrigger render={<button type="button" className="text-muted-foreground hover:text-foreground" aria-label={`What is ${k.label}?`} data-print="hide" />}>
            <CircleHelp className="size-4" aria-hidden />
          </TooltipTrigger>
          <TooltipContent className="max-w-64">{k.definition}</TooltipContent>
        </Tooltip>
      </header>
      <p className="text-2xl font-bold tabular-nums">{formatKpi(k, k.value)}</p>
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {delta && <span className={cn("rounded-full px-1.5 py-0.5 font-medium", delta.good ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400" : "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400")}>{delta.text}</span>}
        <span>Previous: {formatKpi(k, k.previous)}</span>
      </p>
      <ChartContainer config={trendConfig} className="aspect-auto h-14 w-full" data-print-inline aria-label={`${k.label}, last 12 months`}>
        <LineChart data={data} margin={{ top: 4, right: 2, bottom: 2, left: 2 }}>
          <YAxis hide domain={["auto", "auto"]} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator labelKey="month" formatter={(v) => formatKpi(k, typeof v === "number" ? (k.format === "money" ? v * 100 : v) : null)} />} />
          <Line dataKey="value" type="monotone" stroke="var(--color-value)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
        </LineChart>
      </ChartContainer>
      <Link href={k.path} className="self-start text-xs font-medium text-brand-dark hover:underline">
        View report
      </Link>
    </article>
  );
}

export function KpisScreen() {
  return <WithData resources={["ledger", "documents", "allocations"]}>{(S) => <Kpis S={S} />}</WithData>;
}

function Kpis({ S }: { S: ErpData }) {
  const [range, setRange] = useState<DateRange>({ preset: "thisFY" });
  const r = resolveRange(range);
  const from = r.from ?? "2000-01-01";
  const to = r.to ?? today();
  const kpis = useMemo(() => computeKpis(S, { from, to }), [S, from, to]);
  return (
    <ScreenFrame wide>
      <PageHeader crumbs={[REPORTS_CRUMB, { label: "KPIs" }]} title="KPIs" description="Key measures for the period against the previous period of the same length, with a 12-month trend. Amounts in PKR, posted entries only." />
      <FilterBar onPrint={printPage}>
        <DateRangeChip value={range} onChange={setRange} />
      </FilterBar>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-print-grid>
        {kpis.map((k) => (
          <KpiCard key={k.id} k={k} />
        ))}
      </div>
    </ScreenFrame>
  );
}
