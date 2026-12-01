"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Banknote, BookOpen, ChevronRight, FileText, HandCoins, Landmark, Plus, ScrollText, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { fmt, labelType, ledgerSum, money, outstanding, partyName, pnl, today } from "../lib/format";
import type { ErpData } from "../lib/types";
import { useErpActions } from "../actions";
import { useUI } from "../ui/feedback";
import { DATE_PRESETS, FilterSelect, resolveRange, StatusBadge, type DatePreset } from "../kit";
import { isCreateOff, useVisibility } from "../shell/visibility";
import { CreateMenuContent } from "../shell/create-menu";
import { ScreenFrame, WithData } from "./screen";

const RESOURCES = ["documents", "ledger", "allocations", "statements", "matches"] as const;

/** /app/homepage — QBO Home: greeting, app chips, create actions, "Business at a glance". */
export function HomeScreen() {
  return (
    <WithData resources={[...RESOURCES]} skeleton={<HomeSkeleton />}>
      {(S) => <Home S={S} />}
    </WithData>
  );
}

function greeting() {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Karachi" }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Home({ S }: { S: ErpData }) {
  const { nav, v } = useVisibility();
  const { create } = useErpActions();
  const { dialog, close } = useUI();
  const first = (S.currentUser.name || "").split(/\s+/)[0];

  const actions = (
    [
      ["Create invoice", "Bill a customer in PKR", "Invoice", FileText, "bg-accent text-primary"],
      ["Record expense", "Log a purchase or bill", "Expense", Banknote, "bg-success-soft text-success"],
      ["Receive payment", "Money in from a customer", "Receipt", HandCoins, "bg-success-soft text-success"],
      ["Pay bills", "Pay what you owe suppliers", "Payment", Wallet, "bg-warning-soft text-warning"],
      ["Add bank deposit", "Record money into the bank", "Bank deposit", Landmark, "bg-accent text-primary"],
      ["Create cheque", "Write a cheque to a supplier", "Cheque", ScrollText, "bg-secondary text-foreground"],
      ["Journal entry", "Post a ledger adjustment", "Journal", BookOpen, "bg-secondary text-foreground"],
    ] as const
  )
    .filter(([, , type]) => !isCreateOff(v, { type }))
    .map(([label, sub, type, Icon, tone]) => ({ label, sub, Icon, tone, onClick: () => create(type) }));

  return (
    <ScreenFrame>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl leading-tight font-semibold tracking-tight sm:text-[28px]">
            {greeting()}
            {first ? `, ${first}` : ""}
          </h1>
          <p className="text-muted-foreground">
            Here is what is happening at {S.config.name || "your company"} today, {new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Karachi" })}.
          </p>
        </div>
        {!isCreateOff(v, { type: "Invoice" }) && (
          <Button size="lg" onClick={() => create("Invoice")}>
            <Plus aria-hidden /> New invoice
          </Button>
        )}
      </div>

      {S.config.demoActive && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          Demo data is loaded: fictional DEMO- transactions are included in the totals. Remove it in Settings → Tools before going live.
        </div>
      )}

      <nav aria-label="Apps" className="flex flex-wrap gap-2">
        {nav.map((a) => (
          <Link
            key={a.id}
            href={`/app/${a.items[0].path}`}
            className="flex items-center gap-2 rounded-full border bg-card py-1.5 pr-3.5 pl-1.5 text-sm font-medium shadow-xs outline-none transition-colors hover:border-primary/30 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-6 items-center justify-center rounded-full bg-accent text-primary" aria-hidden>
              <a.icon className="size-3.5" />
            </span>
            {a.label}
          </Link>
        ))}
      </nav>

      <section aria-labelledby="create-actions" className="flex flex-col gap-2">
        <h2 id="create-actions" className="text-sm font-semibold text-muted-foreground">
          Quick actions
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {actions.slice(0, 4).map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={a.onClick}
              className="group flex items-center gap-3 rounded-xl border bg-card p-4 text-left shadow-card outline-none transition-all duration-150 hover:-translate-y-px hover:border-primary/30 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", a.tone)} aria-hidden>
                <a.Icon className="size-5" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-semibold">{a.label}</span>
                <span className="truncate text-xs text-muted-foreground">{a.sub}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {actions.slice(4).map((a) => (
            <Button key={a.label} variant="outline" onClick={a.onClick}>
              <Plus aria-hidden /> {a.label}
            </Button>
          ))}
          <Button variant="ghost" onClick={() => dialog("Create", <CreateMenuContent onDone={close} />, { size: "lg" })}>
            Show all <ChevronRight aria-hidden />
          </Button>
        </div>
      </section>

      <section aria-labelledby="glance" className="flex flex-col gap-3">
        <h2 id="glance" className="text-lg font-semibold">
          Business at a glance
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <NeedsAttention S={S} />
          <BankAccounts S={S} />
          <ProfitAndLoss S={S} />
          <Expenses S={S} />
          <CashFlow S={S} className="md:col-span-2" />
        </div>
      </section>

      <RecentActivity S={S} />
    </ScreenFrame>
  );
}

function GlanceCard({ title, description, action, children, index, className }: { title: string; description?: ReactNode; action?: ReactNode; children: ReactNode; index: number; className?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.05, type: "spring", stiffness: 260, damping: 26 }} className={className}>
      <Card className="h-full">
        <CardHeader>
          <CardTitle className="text-base font-semibold">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
          {action && <CardAction>{action}</CardAction>}
        </CardHeader>
        <CardContent className="flex flex-1 flex-col">{children}</CardContent>
      </Card>
    </motion.div>
  );
}

function Metric({ label, value, href, tone }: { label: string; value: ReactNode; href?: string; tone?: "warn" }) {
  const body = (
    <>
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-semibold tabular-nums", tone === "warn" && "text-destructive")}>{value}</span>
    </>
  );
  return href ? (
    <Link href={href} className="flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
      {body}
    </Link>
  ) : (
    <div className="flex items-center justify-between gap-3 px-2 py-2 text-sm">{body}</div>
  );
}

function NeedsAttention({ S }: { S: ErpData }) {
  const t = today();
  const overdue = (type: string) => S.documents.filter((d) => d.type === type && d.status === "Posted" && (d.data.due ?? "") < t && outstanding(S, d) > 0);
  const overdueInv = overdue("Invoice");
  const overdueBills = overdue("Bill");
  const submitted = S.documents.filter((d) => d.status === "Submitted").length;
  const drafts = S.documents.filter((d) => d.status === "Draft").length;
  const unmatched = S.statements.filter((s) => !S.matches.some((m) => m.statement === s.id)).length;
  return (
    <GlanceCard index={0} title="Needs attention" description="Things waiting on you">
      <div className="-mx-2 flex flex-col divide-y">
        <Metric label="Overdue invoices" value={overdueInv.length} href="/app/invoices" tone={overdueInv.length ? "warn" : undefined} />
        <Metric label="Overdue bills" value={overdueBills.length} href="/app/bills" tone={overdueBills.length ? "warn" : undefined} />
        <Metric label="Bank lines to review" value={unmatched} href="/app/banking" />
        {S.config.approvals && <Metric label="Awaiting approval" value={submitted} href="/app/expenses" />}
        <Metric label="Draft transactions" value={drafts} />
      </div>
    </GlanceCard>
  );
}

function BankAccounts({ S }: { S: ErpData }) {
  const banks = S.accounts.filter((a) => a.type === "Bank" && a.active);
  const total = banks.reduce((s, a) => s + ledgerSum(S, a.id), 0);
  return (
    <GlanceCard
      index={1}
      title="Bank accounts"
      description="Ledger balances in PKR"
      action={
        <Button variant="link" size="sm" nativeButton={false} render={<Link href="/app/banking" />}>
          Go to banking
        </Button>
      }
    >
      <div className="mb-2 text-2xl font-bold tabular-nums">{money(total)}</div>
      <div className="-mx-2 flex flex-col divide-y">
        {banks.length === 0 ? (
          <p className="px-2 py-2 text-sm text-muted-foreground">No bank accounts yet.</p>
        ) : (
          banks.map((a) => <Metric key={a.id} label={`${a.name} · ${a.currency ?? "PKR"}`} value={fmt(ledgerSum(S, a.id))} href={`/app/chartofaccounts/${a.id}`} />)
        )}
      </div>
    </GlanceCard>
  );
}

const PERIODS = DATE_PRESETS.filter((p) => ["thisMonth", "lastMonth", "thisFY", "lastFY", "last12Months"].includes(p.id));

function PeriodPicker({ value, onChange }: { value: DatePreset; onChange: (p: DatePreset) => void }) {
  return <FilterSelect label="Period" value={value} onChange={onChange} options={PERIODS.map((p) => ({ value: p.id, label: p.label }))} />;
}

function Bar({ value, max, className, delay = 0 }: { value: number; max: number; className: string; delay?: number }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
      <motion.div className={cn("h-full rounded-full", className)} initial={{ width: 0 }} animate={{ width: `${max && value > 0 ? Math.max(1, (value / max) * 100) : 0}%` }} transition={{ delay, type: "spring", stiffness: 120, damping: 20 }} />
    </div>
  );
}

function ProfitAndLoss({ S }: { S: ErpData }) {
  const [period, setPeriod] = useState<DatePreset>("thisMonth");
  const { from = "0000", to = "9999" } = resolveRange({ preset: period });
  const income = -pnl(S, "Revenue", from, to);
  const expenses = pnl(S, "Expense", from, to);
  const net = income - expenses;
  const max = Math.max(income, expenses, 1);
  return (
    <GlanceCard index={2} title="Profit & Loss" action={<PeriodPicker value={period} onChange={setPeriod} />}>
      <div className="text-xs text-muted-foreground">Net profit</div>
      <div className={cn("mb-4 text-2xl font-bold tabular-nums", net < 0 && "text-destructive")}>{money(net)}</div>
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-1">
          <div className="flex justify-between">
            <span>Income</span>
            <span className="font-medium tabular-nums">{money(income)}</span>
          </div>
          <Bar value={income} max={max} className="bg-emerald-600" />
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex justify-between">
            <span>Expenses</span>
            <span className="font-medium tabular-nums">{money(expenses)}</span>
          </div>
          <Bar value={expenses} max={max} className="bg-primary" delay={0.05} />
        </div>
      </div>
      <Button variant="link" size="sm" className="mt-auto self-start px-0 pt-3" nativeButton={false} render={<Link href="/app/reports/profit-and-loss" />}>
        View report <ArrowRight aria-hidden />
      </Button>
    </GlanceCard>
  );
}

function Expenses({ S }: { S: ErpData }) {
  const [period, setPeriod] = useState<DatePreset>("thisMonth");
  const { from = "0000", to = "9999" } = resolveRange({ preset: period });
  const rows = S.accounts
    .filter((a) => a.type === "Expense")
    .map((a) => ({ a, v: ledgerSum(S, a.id, to, from) }))
    .filter((r) => r.v > 0)
    .sort((x, y) => y.v - x.v);
  const total = rows.reduce((s, r) => s + r.v, 0);
  const top = rows.slice(0, 4);
  return (
    <GlanceCard index={3} title="Expenses" action={<PeriodPicker value={period} onChange={setPeriod} />}>
      <div className="text-xs text-muted-foreground">Total spending</div>
      <div className="mb-4 text-2xl font-bold tabular-nums">{money(total)}</div>
      {top.length === 0 ? (
        <p className="text-sm text-muted-foreground">No posted expenses in this period.</p>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          {top.map((r, i) => (
            <div key={r.a.id} className="flex flex-col gap-1">
              <div className="flex justify-between gap-2">
                <span className="truncate">{r.a.name}</span>
                <span className="font-medium tabular-nums">{money(r.v)}</span>
              </div>
              <Bar value={r.v} max={top[0].v} className="bg-navy" delay={i * 0.04} />
            </div>
          ))}
        </div>
      )}
    </GlanceCard>
  );
}

function CashFlow({ S, className }: { S: ErpData; className?: string }) {
  // Money in / out of bank accounts per month, last 6 months (posted ledger).
  const months = useMemo(() => {
    const banks = new Set(S.accounts.filter((a) => a.type === "Bank").map((a) => a.id));
    const out: { m: string; inflow: number; outflow: number }[] = [];
    const dt = new Date(today() + "T12:00:00Z");
    dt.setUTCDate(1);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(dt);
      d.setUTCMonth(d.getUTCMonth() - i);
      const m = d.toISOString().slice(0, 7);
      let inflow = 0;
      let outflow = 0;
      for (const l of S.ledger)
        if (banks.has(l.account) && l.date.startsWith(m)) {
          inflow += l.debit;
          outflow += l.credit;
        }
      out.push({ m, inflow, outflow });
    }
    return out;
  }, [S]);
  const max = Math.max(1, ...months.flatMap((m) => [m.inflow, m.outflow]));
  const net = months.reduce((s, m) => s + m.inflow - m.outflow, 0);
  return (
    <GlanceCard index={4} title="Cash flow" description="Money in and out of your bank accounts, last 6 months" className={className}>
      <div className="text-xs text-muted-foreground">Net change</div>
      <div className={cn("mb-4 text-2xl font-bold tabular-nums", net < 0 && "text-destructive")}>{money(net)}</div>
      <div className="flex h-40 items-end gap-2 sm:gap-4" role="img" aria-label={months.map((m) => `${m.m}: in ${money(m.inflow)}, out ${money(m.outflow)}`).join("; ")}>
        {months.map((m, i) => (
          <div key={m.m} className="flex h-full flex-1 flex-col items-center gap-1.5" title={`${m.m} · in ${money(m.inflow)} · out ${money(m.outflow)}`}>
            <div className="flex w-full flex-1 items-end justify-center gap-1">
              <motion.div className="w-full max-w-5 rounded-t bg-emerald-600" initial={{ height: "1%" }} animate={{ height: `${Math.max(1, (m.inflow / max) * 100)}%` }} transition={{ delay: 0.1 + i * 0.05, type: "spring", stiffness: 120, damping: 18 }} />
              <motion.div className="w-full max-w-5 rounded-t bg-primary" initial={{ height: "1%" }} animate={{ height: `${Math.max(1, (m.outflow / max) * 100)}%` }} transition={{ delay: 0.15 + i * 0.05, type: "spring", stiffness: 120, damping: 18 }} />
            </div>
            <span className="text-xs text-muted-foreground">{new Date(m.m + "-15").toLocaleDateString("en", { month: "short" })}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-emerald-600" aria-hidden /> Money in
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-primary" aria-hidden /> Money out
        </span>
      </div>
    </GlanceCard>
  );
}

function RecentActivity({ S }: { S: ErpData }) {
  const { view } = useErpActions();
  const recent = S.documents.slice(0, 6);
  return (
    <section aria-labelledby="recent" className="flex flex-col gap-3">
      <h2 id="recent" className="text-lg font-semibold">
        Recent transactions
      </h2>
      <Card className="py-0">
        {recent.length === 0 ? (
          <p className="px-4 py-8 text-center text-muted-foreground">No transactions yet. Use + Create to record your first one.</p>
        ) : (
          <ul className="divide-y">
            {recent.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => view(d.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left text-sm outline-none hover:bg-accent/60 focus-visible:bg-accent">
                  <span className="w-24 shrink-0 text-muted-foreground tabular-nums">{d.date}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{labelType(d.type)}</span> {d.number}
                    <span className="text-muted-foreground"> · {partyName(S, d.party)}</span>
                  </span>
                  <span className="font-medium tabular-nums">
                    {d.currency} {fmt(d.amount)}
                  </span>
                  <StatusBadge status={d.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

function HomeSkeleton() {
  return (
    <ScreenFrame>
      <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-5">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-9 w-72" />
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-32 rounded-full" />
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className={cn("h-64 rounded-xl", i === 4 && "md:col-span-2")} />
          ))}
        </div>
      </div>
    </ScreenFrame>
  );
}
