"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ChevronDown, Mail, Search, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { money, outstanding, today } from "../lib/format";
import type { Doc, ErpData, Party } from "../lib/types";
import { useErpActions } from "../actions";
import { useMutate, useUI } from "../ui/feedback";
import { ColumnSettings, DataTable, FilterBar, MoneyCell, PageHeader, SplitButton, StatusBadge, kitColumns, useDataTable, type Crumb, type KitColumn, printPage } from "../kit";
import { DeletePartyForm, EditPartyForm, PartyForm } from "../dialogs/lists";
import { ScreenFrame, WithData } from "./screen";
import { exportCsv, SummaryTile, TxnList } from "./txn-list";
import type { ScreenProps } from "../shell/screens";

type Kind = "Customer" | "Supplier";
const CFG: Record<Kind, { list: string; crumb: Crumb; title: string; doc: string; pay: string; payLabel: string; types: string[]; create: { label: string; type: string }[] }> = {
  Supplier: {
    list: "/app/suppliers",
    crumb: { label: "Expenses & Bills", href: "/app/expenses" },
    title: "Suppliers",
    doc: "Bill",
    pay: "Payment",
    payLabel: "Make payment",
    types: ["Supplier quotation", "Order", "Acceptance", "Bill", "Payment", "Supplier credit", "Expense"],
    create: [
      { label: "Create bill", type: "Bill" },
      { label: "Pay bills", type: "Payment" },
      { label: "Expense", type: "Expense" },
      { label: "Purchase order", type: "Order" },
      { label: "Supplier quotation", type: "Supplier quotation" },
      { label: "Supplier credit", type: "Supplier credit" },
    ],
  },
  Customer: {
    list: "/app/customers",
    crumb: { label: "Customer Hub", href: "/app/customer-hub" },
    title: "Customers",
    doc: "Invoice",
    pay: "Receipt",
    payLabel: "Receive payment",
    types: ["Sales quotation", "Sales order", "Delivery", "Invoice", "Receipt", "Customer credit", "Sales receipt", "Refund receipt", "Delayed charge", "Delayed credit"],
    create: [
      { label: "Create invoice", type: "Invoice" },
      { label: "Receive payment", type: "Receipt" },
      { label: "Estimate", type: "Sales quotation" },
      { label: "Sales order", type: "Sales order" },
      { label: "Credit note", type: "Customer credit" },
      { label: "Sales receipt", type: "Sales receipt" },
    ],
  },
};

/** Posted bills (suppliers) or invoices (customers) of a party with money still open. */
function openDocs(S: ErpData, kind: Kind, party?: string) {
  return S.documents.filter((d) => d.type === CFG[kind].doc && d.status === "Posted" && (!party || d.party === party) && outstanding(S, d) > 0);
}
/** Open amounts in PKR (foreign documents at their own rate: base / amount). */
const sumOpen = (S: ErpData, docs: Doc[]) => docs.reduce((s, d) => s + (d.amount ? Math.round((outstanding(S, d) * d.base) / d.amount) : 0), 0);
const overdue = (d: Doc) => (d.data.due ?? d.date) < today();

type Row = { p: Party; id: string; name: string; email: string; open: number; overdue: number; count: number };

export function ContactsScreen({ kind }: { kind: Kind }) {
  return <WithData resources={["documents", "ledger", "allocations"]}>{(S) => <Contacts S={S} kind={kind} />}</WithData>;
}

function Contacts({ S, kind }: { S: ErpData; kind: Kind }) {
  const cfg = CFG[kind];
  const router = useRouter();
  const { dialog } = useUI();
  const { create } = useErpActions();
  const mutate = useMutate();
  const owner = S.currentUser?.isOwner === true;
  const [view, setView] = useState<"active" | "inactive">("active");
  const [filter, setFilter] = useState<"all" | "open" | "overdue">("all");
  const [q, setQ] = useState("");

  const allOpen = openDocs(S, kind);
  const rows = useMemo<Row[]>(() => {
    const query = q.trim().toLowerCase();
    return S.parties
      .filter((p) => p.type === kind && (view === "active" ? p.active : !p.active) && (!query || `${p.name} ${p.email ?? ""}`.toLowerCase().includes(query)))
      .map((p) => {
        const mine = allOpen.filter((d) => d.party === p.id);
        return {
          p,
          id: p.id,
          name: p.name,
          email: p.email ?? "",
          open: sumOpen(S, mine),
          overdue: sumOpen(S, mine.filter(overdue)),
          count: S.documents.filter((d) => d.party === p.id).length,
        };
      })
      .filter((r) => filter === "all" || (filter === "open" ? r.open > 0 : r.overdue > 0));
  }, [S, kind, view, q, filter, allOpen]);

  const columns = useMemo(() => {
    const col = kitColumns<Row>();
    return [
      col.accessor("name", { header: `${kind} name`, meta: { label: "Name" }, cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
      col.accessor("email", { header: "Email", meta: { label: "Email" }, cell: (c) => c.getValue() || <span className="text-muted-foreground">—</span> }),
      col.accessor("count", { header: "Transactions", sortFn: "basic", meta: { align: "right", label: "Transactions" } }),
      col.accessor("open", { header: "Open balance (PKR)", sortFn: "basic", meta: { align: "right", label: "Open balance" }, cell: (c) => <MoneyCell minor={c.getValue()} showCurrency={false} /> }),
      col.accessor("overdue", {
        header: "Overdue",
        sortFn: "basic",
        meta: { align: "right", label: "Overdue" },
        cell: (c) => (c.getValue() ? <MoneyCell minor={c.getValue()} showCurrency={false} className="text-destructive" /> : <span className="text-muted-foreground">—</span>),
      }),
      col.display({
        id: "standing",
        header: "Status",
        meta: { label: "Status" },
        cell: (c) => {
          const r = c.row.original;
          return <StatusBadge status={!r.p.active ? "Inactive" : r.overdue > 0 ? "Overdue" : r.open > 0 ? "Open" : "Current"} />;
        },
      }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        meta: { align: "right" },
        cell: (c) => {
          const p = c.row.original.p;
          const first = openDocs(S, kind, p.id)[0];
          return (
            <ButtonGroup onClick={(e) => e.stopPropagation()} className="justify-end">
              {!p.active ? (
                owner ? (
                  <Button variant="ghost" size="sm" className="text-brand-dark" onClick={() => mutate({ action: "restoreParty", id: p.id }, { success: `${p.name} restored` })}>
                    Make active
                  </Button>
                ) : null
              ) : first ? (
                <Button size="sm" className="h-7 rounded-md px-2.5 text-xs" onClick={() => create(cfg.pay, first.id)}>
                  {cfg.payLabel}
                </Button>
              ) : (
                <Button variant="ghost" size="sm" className="text-brand-dark" onClick={() => create(cfg.doc)}>
                  {kind === "Supplier" ? "Create bill" : "Create invoice"}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${p.name}`} />}>
                  <ChevronDown aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuItem onClick={() => router.push(`${cfg.list}/${p.id}`)}>View details</DropdownMenuItem>
                  {p.active && cfg.create.map((x) => (
                    <DropdownMenuItem key={x.type} onClick={() => create(x.type)}>
                      {x.label}
                    </DropdownMenuItem>
                  ))}
                  {owner && p.active && (
                    <DropdownMenuItem variant="destructive" onClick={() => dialog(`Make ${kind.toLowerCase()} inactive`, <DeletePartyForm party={p} />, { size: "sm" })}>
                      Make inactive
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </ButtonGroup>
          );
        },
      }),
    ] as KitColumn<Row>[];
  }, [S, kind, cfg, owner, create, router, dialog, mutate]);
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.id, pageSize: 50, selectable: true });
  const overdueDocs = allOpen.filter(overdue);

  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[cfg.crumb, { label: cfg.title }]}
        title={cfg.title}
        actions={kind === "Customer" ? <Button variant="outline" nativeButton={false} render={<Link href="/app/leads" />}>View leads</Button> : undefined}
        primary={
          <SplitButton
            label={`New ${kind.toLowerCase()}`}
            onClick={() => dialog(`New ${kind.toLowerCase()}`, <PartyForm type={kind} />, { size: "sm" })}
            items={cfg.create.map((x) => ({ label: x.label, onSelect: () => create(x.type) }))}
          />
        }
      />
      <div className="grid gap-3 sm:grid-cols-3" data-print="hide">
        <SummaryTile label={kind === "Supplier" ? "Unpaid bills" : "Unpaid invoices"} value={money(sumOpen(S, allOpen))} sub={`${allOpen.length} open`} active={filter === "open"} onClick={() => setFilter(filter === "open" ? "all" : "open")} />
        <SummaryTile label="Overdue" value={money(sumOpen(S, overdueDocs))} sub={`${overdueDocs.length} overdue`} tone="border-t-destructive" active={filter === "overdue"} onClick={() => setFilter(filter === "overdue" ? "all" : "overdue")} />
        <SummaryTile label={`Active ${cfg.title.toLowerCase()}`} value={S.parties.filter((p) => p.type === kind && p.active).length} sub="Show all" tone="border-t-navy" active={filter === "all"} onClick={() => setFilter("all")} />
      </div>
      {owner && (
        <Tabs value={view} onValueChange={(v) => setView(v as "active" | "inactive")}>
          <TabsList variant="line">
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="inactive">Inactive ({S.parties.filter((p) => p.type === kind && !p.active).length})</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      <FilterBar
        onExport={() => exportCsv(`crossy-${cfg.title.toLowerCase()}.csv`, ["Name", "Email", "Transactions", "Open balance PKR", "Overdue PKR"], rows.map((r) => [r.name, r.email, r.count, (r.open / 100).toFixed(2), (r.overdue / 100).toFixed(2)]))}
        onPrint={printPage}
        settings={<ColumnSettings table={table} />}
      >
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label={`Search ${cfg.title.toLowerCase()}`} placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} className="w-56 pl-8 sm:w-72" />
        </div>
      </FilterBar>
      <DataTable
        table={table}
        onRowClick={(r) => router.push(`${cfg.list}/${r.id}`)}
        empty={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UsersRound />
              </EmptyMedia>
              <EmptyTitle>{view === "inactive" ? `No inactive ${cfg.title.toLowerCase()}` : `No ${cfg.title.toLowerCase()} found`}</EmptyTitle>
              <EmptyDescription>{view === "inactive" ? "Inactive records appear here and can be restored." : `Add your first ${kind.toLowerCase()} to start recording transactions.`}</EmptyDescription>
            </EmptyHeader>
            {view === "active" && <Button onClick={() => dialog(`New ${kind.toLowerCase()}`, <PartyForm type={kind} />, { size: "sm" })}>New {kind.toLowerCase()}</Button>}
          </Empty>
        }
      />
    </ScreenFrame>
  );
}

// ── Detail page: /app/suppliers/<id>, /app/customers/<id> ────────────────────────────────────

export function ContactDetailScreen({ kind, params }: { kind: Kind } & ScreenProps) {
  return <WithData resources={["documents", "ledger", "allocations"]}>{(S) => <ContactDetail S={S} kind={kind} id={params.id} />}</WithData>;
}

function ContactDetail({ S, kind, id }: { S: ErpData; kind: Kind; id: string }) {
  const cfg = CFG[kind];
  const { create } = useErpActions();
  const { dialog } = useUI();
  const mutate = useMutate();
  const owner = S.currentUser?.isOwner === true;
  const p = S.parties.find((x) => x.id === id && x.type === kind);
  if (!p)
    return (
      <ScreenFrame>
        <PageHeader crumbs={[cfg.crumb, { label: cfg.title, href: cfg.list }, { label: "Not found" }]} title={`${kind} not found`} description="It may have been removed, or the link is wrong." />
      </ScreenFrame>
    );
  const open = openDocs(S, kind, p.id);
  const late = open.filter(overdue);
  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[cfg.crumb, { label: cfg.title, href: cfg.list }, { label: p.name }]}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-brand-teal text-base font-bold text-white" aria-hidden>
              {p.name
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]!.toUpperCase())
                .join("")}
            </span>
            {p.name} {!p.active && <StatusBadge status="Inactive" />}
            <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">{kind}</span>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {p.email ? (
              <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1.5 text-primary hover:underline">
                <Mail className="size-4" aria-hidden /> {p.email}
              </a>
            ) : (
              "No email on file"
            )}
            {p.address && <span className="text-muted-foreground">{p.address.split("\n").join(", ")}</span>}
          </span>
        }
        actions={<>
          <Button variant="outline" size="lg" onClick={() => dialog(`Edit ${kind.toLowerCase()}`, <EditPartyForm party={p} />, { size: "sm" })}>Edit details</Button>
          {kind === "Customer" && <Button variant="outline" size="lg" render={<Link href={`/app/reports/customer-statement?party=${encodeURIComponent(p.id)}`} />} nativeButton={false}>Customer statement</Button>}
          {owner &&
          (p.active ? (
            <Button variant="outline" size="lg" onClick={() => dialog(`Make ${kind.toLowerCase()} inactive`, <DeletePartyForm party={p} />, { size: "sm" })}>
              Make inactive
            </Button>
          ) : (
            <Button variant="outline" size="lg" onClick={() => mutate({ action: "restoreParty", id: p.id }, { success: `${p.name} restored` })}>
              Make active
            </Button>
          ))}
        </>}
        primary={p.active && <SplitButton label="New transaction" onClick={() => create(cfg.create[0].type)} items={cfg.create.map((x) => ({ label: x.label, onSelect: () => create(x.type) }))} />}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryTile label="Open balance (PKR)" value={money(sumOpen(S, open))} sub={`${open.length} ${kind === "Supplier" ? "unpaid bills" : "unpaid invoices"}`} />
        <SummaryTile label="Overdue (PKR)" value={money(sumOpen(S, late))} sub={`${late.length} overdue`} tone="border-t-destructive" />
        <SummaryTile label="Transactions" value={S.documents.filter((d) => d.party === p.id).length} sub={<Link href={cfg.list}>Back to {cfg.title.toLowerCase()}</Link>} tone="border-t-navy" />
      </div>
      {open.length > 0 && (
        <section className="overflow-hidden rounded-xl border bg-card shadow-card">
          <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
            <h2 className="font-semibold">{kind === "Supplier" ? "Open bills to pay" : "Open invoices to collect"}</h2>
            <span className="text-xs text-muted-foreground">
              {open.length} {kind === "Supplier" ? "unpaid bills" : "unpaid invoices"}
            </span>
          </div>
          <ul className="divide-y">
            {open.slice(0, 6).map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 text-sm">
                <span className="w-28 font-mono text-[13px] text-primary">{d.number}</span>
                <span className={overdue(d) ? "w-32 text-destructive" : "w-32 text-muted-foreground"}>Due {d.data.due ?? d.date}</span>
                <StatusBadge status={overdue(d) ? "Overdue" : "Open"} />
                <span className="ml-auto font-semibold tabular-nums">
                  {d.currency} {(outstanding(S, d) / 100).toLocaleString("en-PK", { minimumFractionDigits: 2 })}
                </span>
                <Button size="sm" variant="secondary" className="bg-accent text-primary hover:bg-accent/70" onClick={() => create(cfg.pay, d.id)}>
                  {kind === "Supplier" ? "Make payment" : "Receive payment"}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <h2 className="text-lg font-semibold">Transaction list</h2>
      <TxnList S={S} crumbs={[]} title={`${p.name} transactions`} types={cfg.types} party={p.id} balances embedded />
    </ScreenFrame>
  );
}
