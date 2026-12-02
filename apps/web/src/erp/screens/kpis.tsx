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

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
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

/** "PKR 14.8M", "PKR 912k": the card headline. The exact amount is in the tooltip and the report. */
export function compactKpi(k: Pick<Kpi, "format">, v: number | null) {
  if (k.format !== "money" || v === null || !Number.isFinite(v)) return formatKpi(k, v);
  const pkr = v / 100;
  const abs = Math.abs(pkr);
  const sign = pkr < 0 ? "−" : "";
  if (abs >= 1_000_000_000) return `PKR ${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `PKR ${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `PKR ${sign}${Math.round(abs / 1000)}k`;
  return formatKpi(k, v);
}

const TONE = { good: "var(--success)", bad: "var(--destructive)", flat: "var(--muted-foreground)" } as const;

function KpiCard({ k }: { k: Kpi }) {
  const delta = changeLabel(k);
  const tone = !delta ? "flat" : delta.good ? "good" : "bad";
  const trendConfig = { value: { label: k.label, color: TONE[tone] } } satisfies ChartConfig;
  const data = k.trend.map((t) => ({ month: t.month, value: t.value === null ? null : k.format === "money" ? t.value / 100 : t.value }));
  return (
    <article className="flex flex-col justify-between gap-2 rounded-xl border bg-card p-4 shadow-card">
      <header className="flex items-start justify-between gap-2">
        <Link href={k.path} className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline" title="Open the report">
          {k.label}
        </Link>
        <Tooltip>
          <TooltipTrigger render={<button type="button" className="text-muted-foreground/70 hover:text-foreground" aria-label={`What is ${k.label}?`} data-print="hide" />}>
            <CircleHelp className="size-3.5" aria-hidden />
          </TooltipTrigger>
          <TooltipContent className="max-w-64">{k.definition}</TooltipContent>
        </Tooltip>
      </header>
      <div>
        <p className="text-xl font-semibold tracking-tight tabular-nums" title={formatKpi(k, k.value)}>
          {compactKpi(k, k.value)}
        </p>
        <p className="text-xs text-muted-foreground tabular-nums">Previous: {compactKpi(k, k.previous)}</p>
      </div>
      <div className="flex items-end justify-between gap-3">
        <span className={cn("text-xs font-semibold tabular-nums", tone === "good" ? "text-success" : tone === "bad" ? "text-destructive" : "text-muted-foreground")}>
          {delta ? delta.text : change(k) === 0 ? "No change" : "No comparison"}
          {delta && <span className="sr-only">{delta.good ? " (better)" : " (worse)"}</span>}
        </span>
        <ChartContainer config={trendConfig} className="aspect-auto h-8 w-24 shrink-0" data-print-inline aria-label={`${k.label}, last 12 months`}>
          <LineChart data={data} margin={{ top: 3, right: 2, bottom: 3, left: 2 }}>
            <YAxis hide domain={["auto", "auto"]} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent hideIndicator labelKey="month" formatter={(v) => formatKpi(k, typeof v === "number" ? (k.format === "money" ? v * 100 : v) : null)} />} />
            <Line dataKey="value" type="monotone" stroke="var(--color-value)" strokeWidth={2} strokeLinecap="round" dot={false} connectNulls isAnimationActive={false} />
          </LineChart>
        </ChartContainer>
      </div>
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
  const label = `${dayLabel(from)} – ${dayLabel(to)}`;
  return (
    <ScreenFrame wide>
      <PageHeader crumbs={[REPORTS_CRUMB, { label: "KPIs" }]} title="KPIs" description={`${kpis.length} core financial indicators for ${label} vs the previous period of the same length, with a 12-month trend. Amounts in PKR, posted entries only.`} />
      <FilterBar onPrint={printPage}>
        <DateRangeChip value={range} onChange={setRange} />
      </FilterBar>
      <div className="grid items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4" data-print-grid>
        {kpis.map((k) => (
          <KpiCard key={k.id} k={k} />
        ))}
      </div>
    </ScreenFrame>
  );
}
