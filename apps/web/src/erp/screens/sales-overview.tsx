"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardAction } from "@/components/ui/card";
import { fmt, money, outstanding, partyName, pnl, today } from "../lib/format";
import type { Doc, ErpData } from "../lib/types";
import { useErpActions } from "../actions";
import { PageHeader, SplitButton, StatusBadge, resolveRange, FilterBar, printPage } from "../kit";
import { ScreenFrame, WithData } from "./screen";
import { displayStatus, SummaryTile } from "./txn-list";

const pkrOpen = (S: ErpData, d: Doc) => (d.amount ? Math.round((outstanding(S, d) * d.base) / d.amount) : 0);

/** /app/salesoverview — Sales & Get Paid › Overview: open, overdue and paid this month, trends, top customers. */
export function SalesOverviewScreen() {
  return <WithData resources={["documents", "ledger", "allocations"]}>{(S) => <Overview S={S} />}</WithData>;
}

function Overview({ S }: { S: ErpData }) {
  const { create, view } = useErpActions();
  const t = today();
  const month = t.slice(0, 7);
  const invoices = S.documents.filter((d) => d.type === "Invoice" && d.status === "Posted");
  const open = invoices.filter((d) => outstanding(S, d) > 0);
  const late = open.filter((d) => (d.data.due ?? d.date) < t);
  const notDue = open.filter((d) => (d.data.due ?? d.date) >= t);
  const paidThisMonth = S.documents.filter((d) => d.type === "Receipt" && d.status === "Posted" && d.date.startsWith(month));
  const sum = (ds: Doc[]) => ds.reduce((s, d) => s + pkrOpen(S, d), 0);

  // Income per month, last 6 months (posted revenue accounts).
  const months: { m: string; v: number; c: number }[] = [];
  const dt = new Date(t + "T12:00:00Z");
  dt.setUTCDate(1);
  for (let i = 5; i >= 0; i--) {
    const d = new Date(dt);
    d.setUTCMonth(d.getUTCMonth() - i);
    const m = d.toISOString().slice(0, 7);
    months.push({ m, v: -pnl(S, "Revenue", m + "-01", m + "-31"), c: S.documents.filter((d) => d.type === "Receipt" && d.status === "Posted" && d.date.startsWith(m)).reduce((t, d) => t + d.base, 0) });
  }
  const max = Math.max(1, ...months.map((m) => Math.max(m.v, m.c)));
  const totalInvoiced = months.reduce((t, m) => t + m.v, 0);
  const totalCollected = months.reduce((t, m) => t + m.c, 0);

  const fy = resolveRange({ preset: "thisFY" });
  const byCustomer = new Map<string, number>();
  for (const d of invoices) if (d.party && d.date >= fy.from! && d.date <= fy.to!) byCustomer.set(d.party, (byCustomer.get(d.party) ?? 0) + d.base);
  const top = [...byCustomer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[{ label: "Sales", href: "/app/salesoverview" }, { label: "Overview" }]}
        title="Sales overview"
        actions={
          <Button variant="outline" size="lg" onClick={() => create("Receipt")}>
            Receive payment
          </Button>
        }
        primary={
          <SplitButton
            label="Create invoice"
            onClick={() => create("Invoice")}
            items={[
              { label: "Estimate", onSelect: () => create("Sales quotation") },
              { label: "Sales order", onSelect: () => create("Sales order") },
              { label: "Credit note", onSelect: () => create("Customer credit") },
            ]}
          />
        }
      />
      <FilterBar onPrint={printPage} />
      <div className="grid gap-3 sm:grid-cols-3 print:grid-cols-3">
        <SummaryTile label="Open invoices (not due yet)" value={money(sum(notDue))} sub={`${notDue.length} invoices`} />
        <SummaryTile label="Overdue" value={money(sum(late))} sub={`${late.length} invoices`} tone="border-t-destructive" />
        <SummaryTile label="Paid this month" value={money(paidThisMonth.reduce((s, d) => s + d.base, 0))} sub={`${paidThisMonth.length} payments`} tone="border-t-emerald-600" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3" data-print-grid>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-semibold">6-month income</CardTitle>
            <CardDescription>Invoiced (posted revenue) vs collected (payments received)</CardDescription>
            <CardAction>
              <span className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-primary" aria-hidden /> Invoiced</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-brand-teal" aria-hidden /> Collected</span>
              </span>
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="flex h-44 items-end gap-3" role="img" aria-label={months.map((m) => `${m.m}: ${money(m.v)}`).join("; ")}>
              {months.map((m, i) => (
                <div key={m.m} className="flex h-full flex-1 flex-col items-center gap-1.5" title={`${m.m} · ${money(m.v)}`}>
                  <div className="flex w-full flex-1 items-end justify-center gap-1">
                    <motion.div className="w-full max-w-7 rounded-t-md bg-primary" initial={{ height: "1%" }} animate={{ height: `${m.v > 0 ? Math.max(2, (m.v / max) * 100) : 1}%` }} transition={{ delay: 0.05 * i, type: "spring", stiffness: 120, damping: 18 }} />
                    <motion.div className="w-full max-w-7 rounded-t-md bg-brand-teal" initial={{ height: "1%" }} animate={{ height: `${m.c > 0 ? Math.max(2, (m.c / max) * 100) : 1}%` }} transition={{ delay: 0.05 * i + 0.03, type: "spring", stiffness: 120, damping: 18 }} />
                  </div>
                  <span className="text-xs text-muted-foreground">{new Date(m.m + "-15").toLocaleDateString("en", { month: "short" })}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap justify-between gap-2 border-t pt-3 text-sm text-muted-foreground">
              <span>
                6-month total invoiced: <strong className="text-foreground tabular-nums">{money(totalInvoiced)}</strong>
              </span>
              <span>
                Collection rate: <strong className="text-success tabular-nums">{totalInvoiced ? `${((totalCollected / totalInvoiced) * 100).toFixed(1)}%` : "—"}</strong>
              </span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">Top customers</CardTitle>
            <CardDescription>Invoiced this financial year</CardDescription>
          </CardHeader>
          <CardContent>
            {top.length === 0 ? (
              <p className="text-sm text-muted-foreground">No invoices this financial year.</p>
            ) : (
              <ol className="flex flex-col divide-y text-sm">
                {top.map(([id, v]) => (
                  <li key={id}>
                    <Link href={`/app/customers/${id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-primary">
                      <span className="truncate font-medium">{partyName(S, id)}</span>
                      <span className="font-medium tabular-nums">{money(v)}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold">Invoices to follow up</CardTitle>
          <CardDescription>Overdue first, then the soonest due</CardDescription>
          <CardAction>
            <Button variant="link" size="sm" nativeButton={false} render={<Link href="/app/invoices" />}>
              All invoices
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {open.length === 0 ? (
            <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
              Nothing outstanding.
              <Button size="sm" onClick={() => create("Invoice")}>
                <Plus aria-hidden /> Create invoice
              </Button>
            </div>
          ) : (
            <ul className="-mx-2 flex flex-col divide-y">
              {[...open]
                .sort((a, b) => (a.data.due ?? a.date).localeCompare(b.data.due ?? b.date))
                .slice(0, 8)
                .map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 py-2.5 text-sm">
                    <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => view(d.id)}>
                      <span className="font-medium">{d.number}</span> · {partyName(S, d.party)} · due {d.data.due ?? d.date}
                    </button>
                    <span className="tabular-nums">
                      {d.currency} {fmt(outstanding(S, d))}
                    </span>
                    <StatusBadge status={displayStatus(S, d)} />
                    <Button size="sm" variant="ghost" className="text-brand-dark" onClick={() => create("Receipt", d.id)}>
                      Receive payment
                    </Button>
                  </li>
                ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </ScreenFrame>
  );
}
