"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus, TriangleAlert } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, FilterBar, printPage } from "../kit";
import { DialogForm, SelectInput, TextInput } from "../kit/fields";
import { firstShortfall, forecast, type ForecastSource, type PlanItem } from "../lib/cash-forecast";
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
  const [tab, setTab] = useState<"overview" | "planner">("planner");
  return (
    <ScreenFrame wide>
      <PageHeader crumbs={[REPORTS_CRUMB, { label: "Cash flow" }]} title="Cash flow" description="Where your cash has been, and where it is heading over the next 13 weeks." />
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
      <section className="flex flex-col gap-1 rounded-xl border bg-card p-4 lg:col-span-2">
        <p className="text-sm text-muted-foreground">Cash in bank today</p>
        <p className="text-3xl font-bold tabular-nums">PKR {fmt(cashAt(S, today()))}</p>
        <Link href="/app/banking" className="text-xs font-medium text-brand-dark hover:underline">
          Bank transactions
        </Link>
      </section>
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-4" aria-label="Money in and out">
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
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-4" aria-label="Cash balance">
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

function Planner({ S }: { S: ErpData }) {
  const { dialog } = useUI();
  const [include, setInclude] = useState<ForecastSource[]>(SOURCES.map((s) => s.id));
  const [openWeek, setOpenWeek] = useState<string | null>(null);
  const weeks = useMemo(() => forecast(S, today(), WEEKS, S.recurring, S.cashPlan, include), [S, include]);
  const short_ = firstShortfall(weeks);
  const chart = weeks.map((w) => ({ week: dayMonth(w.start), balance: pkr(w.closing) }));
  const canChange = (p: PlanItem & { creator?: string }) => p.creator === S.currentUser.id || S.currentUser.isOwner;

  return (
    <div className="flex flex-col gap-4">
      {short_ ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Cash may run short in the week of {dayMonth(short_.start)}</AlertTitle>
          <AlertDescription>The forecast balance falls to PKR {fmt(short_.closing)}. Chase open invoices, move bills or add expected money in below.</AlertDescription>
        </Alert>
      ) : (
        <p className="text-sm text-muted-foreground">Cash stays above zero for the next {WEEKS} weeks with the items included below.</p>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]" data-print-grid>
        <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4" aria-label="Forecast">
          <h2 className="font-semibold">Forecast cash balance</h2>
          <ChartContainer config={balanceConfig} className="aspect-auto h-64 w-full">
            <AreaChart data={chart}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="week" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis tickFormatter={short} tickLine={false} axisLine={false} width={44} fontSize={11} />
              <ReferenceLine y={0} stroke="var(--destructive)" strokeDasharray="4 4" />
              <ChartTooltip content={<ChartTooltipContent formatter={(v) => money(v)} />} />
              <Area dataKey="balance" type="monotone" stroke="var(--color-balance)" fill="var(--color-balance)" fillOpacity={0.15} strokeWidth={2} />
            </AreaChart>
          </ChartContainer>
        </section>
        <section className="flex flex-col gap-2 rounded-xl border bg-card p-4" aria-label="Included in the forecast">
          <h2 className="font-semibold">Include</h2>
          {SOURCES.map((s) => (
            <label key={s.id} className="flex items-center gap-2 text-sm">
              <Checkbox checked={include.includes(s.id)} onCheckedChange={(on) => setInclude((c) => (on ? [...c, s.id] : c.filter((x) => x !== s.id)))} />
              {s.label}
            </label>
          ))}
          <p className="mt-1 text-xs text-muted-foreground">Overdue invoices and bills are counted in the first week. Foreign-currency documents use their own exchange rate.</p>
        </section>
      </div>

      <section className="overflow-hidden rounded-xl border bg-card" aria-label="Week by week">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Week</TableHead>
              <TableHead className="text-right">Opening</TableHead>
              <TableHead className="text-right">Money in</TableHead>
              <TableHead className="text-right">Money out</TableHead>
              <TableHead className="text-right">Closing</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {weeks.map((w) => (
              <Fragment key={w.start}>
                <TableRow className={w.events.length ? "cursor-pointer" : undefined} onClick={() => w.events.length && setOpenWeek(openWeek === w.start ? null : w.start)}>
                  <TableCell className="flex items-center gap-1">
                    {w.events.length ? openWeek === w.start ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden /> : <span className="w-4" />}
                    {dayMonth(w.start)} – {dayMonth(w.end)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(w.opening)}</TableCell>
                  <TableCell className="text-right tabular-nums">{w.in ? fmt(w.in) : ""}</TableCell>
                  <TableCell className="text-right tabular-nums">{w.out ? fmt(w.out) : ""}</TableCell>
                  <TableCell className={`text-right font-medium tabular-nums ${w.closing < 0 ? "text-destructive" : ""}`}>{fmt(w.closing)}</TableCell>
                </TableRow>
                {openWeek === w.start &&
                  w.events.map((e, i) => (
                    <TableRow key={i} className="bg-muted/30 text-xs">
                      <TableCell className="pl-9">
                        {dayMonth(e.date)} · {e.path ? <Link href={e.path} className="text-brand-dark hover:underline">{e.label}</Link> : e.label}
                      </TableCell>
                      <TableCell />
                      <TableCell className="text-right tabular-nums">{e.amount > 0 ? fmt(e.amount) : ""}</TableCell>
                      <TableCell className="text-right tabular-nums">{e.amount < 0 ? fmt(-e.amount) : ""}</TableCell>
                      <TableCell className="text-muted-foreground">{SOURCES.find((s) => s.id === e.source)?.label}</TableCell>
                    </TableRow>
                  ))}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border bg-card p-4" aria-label="Planned items">
        <header className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Planned items</h2>
            <p className="text-xs text-muted-foreground">Expected money in or out that is not in the books yet. Shared with everyone in the company.</p>
          </div>
          <Button onClick={() => dialog("Add planned item", <PlanItemForm />, { size: "md" })}>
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
