"use client";

import { Fragment, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { labelType, money, outstanding, today } from "../lib/format";
import type { Doc, ErpData } from "../lib/types";
import { useErpActions } from "../actions";
import type { Crumb } from "../kit";
import { WithData } from "./screen";
import { SummaryTile, TxnList } from "./txn-list";

export type ListConfig = {
  crumb: Crumb;
  title: string;
  description?: string;
  types: string[];
  partyLabel: string;
  create: { label: string; type: string }[];
  /** Bills / invoices: open balance column and the Unpaid / Overdue / Paid money bar. */
  money?: "Bill" | "Invoice";
  /** Purchase or sales cycle steps shown as a strip above the list. */
  cycle?: { type: string; label: string }[];
};

const RESOURCES = ["documents", "ledger", "allocations"] as const;

/** Builds a list screen from its config (one per route in screens.tsx). */
export function listScreen(cfg: ListConfig) {
  function ListScreen() {
    return <WithData resources={[...RESOURCES]}>{(S) => <DocList S={S} cfg={cfg} />}</WithData>;
  }
  ListScreen.displayName = `ListScreen(${cfg.title})`;
  return ListScreen;
}

type MoneyFilter = "all" | "unpaid" | "overdue" | "paid";

function DocList({ S, cfg }: { S: ErpData; cfg: ListConfig }) {
  const [filter, setFilter] = useState<MoneyFilter>("all");
  const where = cfg.money ? moneyWhere(S, cfg.money, filter) : undefined;
  return (
    <TxnList
      S={S}
      crumbs={[cfg.crumb, { label: cfg.title }]}
      title={cfg.title}
      description={cfg.description}
      types={cfg.types}
      partyLabel={cfg.partyLabel}
      balances={!!cfg.money}
      create={cfg.create}
      where={where}
      summary={
        <>
          {cfg.cycle && <CycleStrip S={S} steps={cfg.cycle} />}
          {cfg.money && <MoneyBar S={S} type={cfg.money} value={filter} onChange={setFilter} />}
        </>
      }
    />
  );
}

const isOpen = (S: ErpData, d: Doc) => d.status === "Posted" && outstanding(S, d) > 0;
const isLate = (S: ErpData, d: Doc) => isOpen(S, d) && (d.data.due ?? d.date) < today();
const pkrOpen = (S: ErpData, d: Doc) => (d.amount ? Math.round((outstanding(S, d) * d.base) / d.amount) : 0);

function moneyWhere(S: ErpData, type: string, f: MoneyFilter): ((d: Doc) => boolean) | undefined {
  if (f === "all") return undefined;
  return (d) => d.type === type && (f === "unpaid" ? isOpen(S, d) : f === "overdue" ? isLate(S, d) : d.status === "Posted" && outstanding(S, d) <= 0);
}

/** QBO money bar: Unpaid, Overdue, Paid (last 30 days); each tile filters the list. */
function MoneyBar({ S, type, value, onChange }: { S: ErpData; type: string; value: MoneyFilter; onChange: (f: MoneyFilter) => void }) {
  const docs = S.documents.filter((d) => d.type === type);
  const open = docs.filter((d) => isOpen(S, d));
  const late = docs.filter((d) => isLate(S, d));
  const since = new Date(Date.parse(today()) - 30 * 86400000).toISOString().slice(0, 10);
  const payType = type === "Bill" ? "Payment" : "Receipt";
  const paid = S.documents.filter((d) => d.type === payType && d.status === "Posted" && d.date >= since);
  const pick = (f: MoneyFilter) => onChange(value === f ? "all" : f);
  return (
    <div className="grid gap-3 sm:grid-cols-3" data-print="hide">
      <SummaryTile label="Unpaid" value={money(open.reduce((s, d) => s + pkrOpen(S, d), 0))} sub={`${open.length} open ${type === "Bill" ? "bills" : "invoices"}`} active={value === "unpaid"} onClick={() => pick("unpaid")} />
      <SummaryTile label="Overdue" value={money(late.reduce((s, d) => s + pkrOpen(S, d), 0))} sub={`${late.length} overdue`} tone="border-t-destructive" active={value === "overdue"} onClick={() => pick("overdue")} />
      <SummaryTile label="Paid in the last 30 days" value={money(paid.reduce((s, d) => s + d.base, 0))} sub={`${paid.length} ${type === "Bill" ? "bill payments" : "payments received"}`} tone="border-t-emerald-600" active={value === "paid"} onClick={() => pick("paid")} />
    </div>
  );
}

/** The cycle (Quotation → PO → Item receipt → Bill → Payment) with counts; each step starts a new one. */
function CycleStrip({ S, steps }: { S: ErpData; steps: { type: string; label: string }[] }) {
  const { create } = useErpActions();
  return (
    <div className="-mx-1 flex items-stretch gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Cycle" data-print="hide">
      {steps.map((st, i) => {
        const docs = S.documents.filter((d) => d.type === st.type && !["Cancelled", "Reversed"].includes(d.status));
        const value = docs.reduce((sum, d) => sum + d.base, 0);
        return (
          <Fragment key={st.type}>
            {i > 0 && <ArrowRight className="size-4 shrink-0 self-center text-muted-foreground/60" aria-hidden />}
            <div className="group flex min-w-44 flex-1 flex-col gap-1.5 rounded-xl border bg-card px-4 py-3.5 shadow-card transition-all hover:-translate-y-px hover:border-primary/30 hover:shadow-md">
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {i + 1}. {st.label}
                </span>
                <span className="flex size-6 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-primary">{docs.length}</span>
              </span>
              <span className="text-lg font-bold tracking-tight tabular-nums">PKR {(value / 100).toLocaleString("en-PK", { maximumFractionDigits: 0 })}</span>
              <Button variant="link" size="sm" className="h-auto justify-start p-0 text-primary" onClick={() => create(st.type)}>
                + New {labelType(st.type).toLowerCase()}
              </Button>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

// ── Configs ───────────────────────────────────────────────────────────────────────────────────

const EXP: Crumb = { label: "Expenses & Bills", href: "/app/expenses" };
const SALES: Crumb = { label: "Sales", href: "/app/sales" };
const HUB: Crumb = { label: "Customer Hub", href: "/app/customers" };
const INV: Crumb = { label: "Inventory", href: "/app/purchaseorders" };

export const PURCHASE_CYCLE = [
  { type: "Supplier quotation", label: "Supplier quotation" },
  { type: "Order", label: "Purchase order" },
  { type: "Acceptance", label: "Item receipt" },
  { type: "Bill", label: "Bill" },
  { type: "Payment", label: "Bill payment" },
];
export const SALES_CYCLE = [
  { type: "Sales quotation", label: "Estimate" },
  { type: "Sales order", label: "Sales order" },
  { type: "Delivery", label: "Delivery" },
  { type: "Invoice", label: "Invoice" },
  { type: "Receipt", label: "Payment received" },
];

const supplierCreate = (first: string) =>
  [
    { label: "Expense", type: "Expense" },
    { label: "Bill", type: "Bill" },
    { label: "Pay bills", type: "Payment" },
    { label: "Supplier credit", type: "Supplier credit" },
    { label: "Purchase order", type: "Order" },
    { label: "Item receipt", type: "Acceptance" },
    { label: "Supplier quotation", type: "Supplier quotation" },
  ].sort((a, b) => (a.type === first ? -1 : b.type === first ? 1 : 0));
const customerCreate = (first: string) =>
  [
    { label: "Invoice", type: "Invoice" },
    { label: "Receive payment", type: "Receipt" },
    { label: "Estimate", type: "Sales quotation" },
    { label: "Sales order", type: "Sales order" },
    { label: "Delivery", type: "Delivery" },
    { label: "Credit note", type: "Customer credit" },
  ].sort((a, b) => (a.type === first ? -1 : b.type === first ? 1 : 0));

const withNew = (list: { label: string; type: string }[]) => list.map((x, i) => (i === 0 ? { ...x, label: `New ${x.label.toLowerCase()}` } : x));

export const LISTS: Record<string, ListConfig> = {
  expenses: {
    crumb: EXP,
    title: "Expense transactions",
    description: "Expenses, bills, bill payments and supplier credits together.",
    types: ["Expense", "Bill", "Payment", "Supplier credit", "Cheque", "Credit card credit", "Pay down credit card"],
    partyLabel: "Payee",
    create: withNew(supplierCreate("Expense")),
  },
  bills: { crumb: EXP, title: "Bills", types: ["Bill"], partyLabel: "Supplier", money: "Bill", create: withNew(supplierCreate("Bill")) },
  billpayments: { crumb: EXP, title: "Bill payments", types: ["Payment"], partyLabel: "Supplier", create: [{ label: "Pay bills", type: "Payment" }] },
  quotations: {
    crumb: EXP,
    title: "Supplier quotations",
    description: "Offers from suppliers. An approved quotation becomes a purchase order.",
    types: ["Supplier quotation"],
    partyLabel: "Supplier",
    create: withNew(supplierCreate("Supplier quotation")),
  },
  purchases: {
    crumb: EXP,
    title: "Purchase cycle",
    description: "Every step from supplier quotation to payment. Each step fetches the approved one before it.",
    types: PURCHASE_CYCLE.map((c) => c.type),
    partyLabel: "Supplier",
    create: withNew(supplierCreate("Supplier quotation")),
    cycle: PURCHASE_CYCLE,
  },
  purchaseorders: { crumb: INV, title: "Purchase orders", types: ["Order"], partyLabel: "Supplier", create: withNew(supplierCreate("Order")) },
  itemreceipts: {
    crumb: INV,
    title: "Item receipts",
    description: "Goods or services received against a purchase order (GRN).",
    types: ["Acceptance"],
    partyLabel: "Supplier",
    create: withNew(supplierCreate("Acceptance")),
  },
  sales: {
    crumb: SALES,
    title: "Sales transactions",
    description: "Estimates, orders, deliveries, invoices, payments and credit notes.",
    types: SALES_CYCLE.map((c) => c.type).concat("Customer credit", "Sales receipt", "Refund receipt", "Delayed charge", "Delayed credit", "Bank deposit"),
    partyLabel: "Customer",
    money: "Invoice",
    create: withNew(customerCreate("Invoice")),
    cycle: SALES_CYCLE,
  },
  invoices: { crumb: SALES, title: "Invoices", types: ["Invoice"], partyLabel: "Customer", money: "Invoice", create: withNew(customerCreate("Invoice")) },
  salesorders: { crumb: SALES, title: "Sales orders", types: ["Sales order"], partyLabel: "Customer", create: withNew(customerCreate("Sales order")) },
  deliveries: {
    crumb: SALES,
    title: "Deliveries",
    description: "Goods delivered or services completed for a sales order. An approved delivery can be invoiced.",
    types: ["Delivery"],
    partyLabel: "Customer",
    create: withNew(customerCreate("Delivery")),
  },
  receipts: { crumb: SALES, title: "Payments received", types: ["Receipt"], partyLabel: "Customer", create: [{ label: "Receive payment", type: "Receipt" }] },
  creditnotes: { crumb: SALES, title: "Credit notes", types: ["Customer credit"], partyLabel: "Customer", create: withNew(customerCreate("Customer credit")) },
  estimates: {
    crumb: HUB,
    title: "Estimates",
    description: "Quotes for customers. An approved estimate becomes a sales order.",
    types: ["Sales quotation"],
    partyLabel: "Customer",
    create: withNew(customerCreate("Sales quotation")),
  },
};

export const LIST_SCREENS = Object.fromEntries(Object.entries(LISTS).map(([path, cfg]) => [path, listScreen(cfg)])) as Record<string, () => ReactNode>;
