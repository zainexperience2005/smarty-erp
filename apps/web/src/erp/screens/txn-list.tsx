"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, CircleCheck, Clock3, FileText, Hash, Hourglass, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { postAction } from "../lib/api";
import { csvCell, download, labelType, outstanding, partyName, POSTABLE, shortDate, STATUSES, today } from "../lib/format";
import { EDITABLE, NEXT_STEP } from "../lib/txn";
import type { Doc, ErpData } from "../lib/types";
import { useErpActions } from "../actions";
import {
  ColumnSettings,
  DataTable,
  DateRangeChip,
  FilterBar,
  FilterPopover,
  FilterSelect,
  MoneyCell,
  PageHeader,
  SplitButton,
  StatusBadge,
  inRange,
  kitColumns,
  useDataTable,
  type Crumb,
  type DateRange,
  type KitColumn,
  printPage,
} from "../kit";
import { ScreenFrame } from "./screen";

/** QBO-style payment state for bills and invoices; other documents show their workflow status. */
export function displayStatus(S: ErpData, d: Doc): string {
  if (!["Bill", "Invoice"].includes(d.type) || d.status !== "Posted") return d.status;
  const open = outstanding(S, d);
  if (open <= 0) return "Paid";
  if ((d.data.due ?? d.date) < today()) return "Overdue";
  return open < d.amount ? "Partially paid" : "Open";
}

/** Download rows as CSV (the export is recorded in the audit log first, like the original). */
export async function exportCsv(name: string, head: string[], rows: (string | number)[][]) {
  await postAction({ action: "export" }).catch(() => undefined);
  download(name, [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
}

type Row = { id: string; date: string; due: string | null; type: string; number: string; party: string; memo: string; amount: number; open: number | null; currency: string; status: string; doc: Doc };

/** The row's main action (QBO "Action" column): pay, receive, continue the cycle, or view. */
function useRowAction() {
  const { view, create } = useErpActions();
  return (S: ErpData, d: Doc): { label: string; run: () => void; pay?: boolean } => {
    if (d.type === "Bill" && d.status === "Posted" && outstanding(S, d) > 0) return { label: "Make payment", pay: true, run: () => create("Payment", d.id) };
    if (d.type === "Invoice" && d.status === "Posted" && outstanding(S, d) > 0) return { label: "Receive payment", pay: true, run: () => create("Receipt", d.id) };
    const next = NEXT_STEP[d.type];
    if (next && d.status === "Approved" && !["Bill", "Invoice"].includes(d.type)) {
      const source = d.type === "Delivery" ? d.data.related : d.id;
      if (source) return { label: `Create ${labelType(next).toLowerCase()}`, run: () => create(next, source) };
    }
    return { label: "View", run: () => view(d.id) };
  };
}

function RowActions({ S, d }: { S: ErpData; d: Doc }) {
  const { view, edit, transition, deleteEntry } = useErpActions();
  const main = useRowAction()(S, d);
  const mine = d.creator === (S.currentUser?.id || S.config.owner);
  const owner = S.currentUser?.isOwner === true;
  return (
    <ButtonGroup onClick={(e) => e.stopPropagation()} className="justify-end">
      <Button variant={main.pay ? "default" : "ghost"} size="sm" className={main.pay ? "h-7 rounded-md px-2.5 text-xs" : "text-brand-dark"} onClick={main.run}>
        {main.label}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${d.number}`} />}>
          <ChevronDown aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onClick={() => view(d.id)}>View</DropdownMenuItem>
          {mine && EDITABLE.includes(d.status) && <DropdownMenuItem onClick={() => edit(d)}>Edit</DropdownMenuItem>}
          {mine && d.status === "Draft" && <DropdownMenuItem onClick={() => transition(d, "Submitted")}>Submit for approval</DropdownMenuItem>}
          {owner && d.status === "Submitted" && <DropdownMenuItem onClick={() => transition(d, "Approved")}>Approve</DropdownMenuItem>}
          {mine && d.status === "Approved" && POSTABLE.includes(d.type) && <DropdownMenuItem onClick={() => transition(d, "Posted")}>Post to ledger</DropdownMenuItem>}
          {mine && d.status === "Posted" && <DropdownMenuItem onClick={() => transition(d, "Reversed")}>Reverse</DropdownMenuItem>}
          {mine && EDITABLE.includes(d.status) && <DropdownMenuItem onClick={() => transition(d, "Cancelled")}>Cancel transaction</DropdownMenuItem>}
          {owner && ["Draft", "Submitted", "Approved", "Cancelled"].includes(d.status) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => deleteEntry(d)}>
                Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}

export type TxnListProps = {
  S: ErpData;
  crumbs: Crumb[];
  title: string;
  description?: ReactNode;
  /** Engine types this list shows. */
  types: string[];
  /** Label of the party column. */
  partyLabel?: string;
  /** Show the open balance column (bills / invoices). */
  balances?: boolean;
  /** Primary split button: first entry is the main action. */
  create?: { label: string; type: string }[];
  /** Secondary actions next to the primary button. */
  actions?: ReactNode;
  /** Cards / tabs above the filter row. */
  summary?: ReactNode;
  /** Extra filter (e.g. a summary card choosing "Overdue"). */
  where?: (d: Doc) => boolean;
  /** Fixed party (supplier / customer detail page). */
  party?: string;
  /** Hide the page header (detail pages render their own). */
  embedded?: boolean;
  csvName?: string;
};

/** QBO list page over documents: header, filters, date chip, table with action column, pager, CSV / print. */
export function TxnList(p: TxnListProps) {
  const { S } = p;
  const { view, create } = useErpActions();
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [party, setParty] = useState("all");
  const [range, setRange] = useState<DateRange>({ preset: "all" });
  const [q, setQ] = useState("");

  const rows = useMemo<Row[]>(() => {
    const query = q.trim().toLowerCase();
    return S.documents
      .filter(
        (d) =>
          p.types.includes(d.type) &&
          (type === "all" || d.type === type) &&
          (!p.party || d.party === p.party) &&
          (party === "all" || d.party === party) &&
          inRange(d.date, range) &&
          (!p.where || p.where(d)) &&
          (status === "all" || displayStatus(S, d) === status || d.status === status) &&
          (!query || [d.number, labelType(d.type), partyName(S, d.party), d.data.description, d.data.reference].join(" ").toLowerCase().includes(query)),
      )
      .map((d) => ({
        id: d.id,
        date: d.date,
        due: ["Bill", "Invoice"].includes(d.type) ? (d.data.due ?? d.date) : null,
        type: labelType(d.type),
        number: d.number,
        party: partyName(S, d.party),
        memo: d.data.description || d.data.reference || "",
        amount: d.amount,
        open: p.balances && ["Bill", "Invoice"].includes(d.type) && d.status === "Posted" ? outstanding(S, d) : null,
        currency: d.currency,
        status: displayStatus(S, d),
        doc: d,
      }));
  }, [S, p, type, status, party, range, q]);

  const columns = useMemo(() => {
    const col = kitColumns<Row>();
    const list: KitColumn<Row>[] = [
      col.accessor("date", { header: "Date", sortFn: "text", meta: { label: "Date", className: "w-28 whitespace-nowrap" }, cell: (c) => shortDate(c.getValue()) }),
      ...(p.types.length > 1 ? [col.accessor("type", { header: "Type", meta: { label: "Type" } })] : []),
      col.accessor("number", { header: "No.", sortFn: "alphanumeric", meta: { label: "No." }, cell: (c) => <span className="font-mono text-[13px] font-medium text-primary">{c.getValue()}</span> }),
    ];
    if (!p.party) list.push(col.accessor("party", { header: p.partyLabel ?? "Payee", meta: { label: p.partyLabel ?? "Payee" } }));
    list.push(
      col.accessor("memo", { header: "Memo", enableSorting: false, meta: { label: "Memo", className: "max-w-40 truncate" } }),
      col.accessor("amount", { header: "Amount", sortFn: "basic", meta: { align: "right", label: "Amount" }, cell: (c) => <MoneyCell minor={c.getValue()} currency={c.row.original.currency} /> }),
    );
    if (p.balances)
      list.push(
        col.accessor("due", {
          header: "Due date",
          sortFn: "text",
          meta: { label: "Due date", className: "whitespace-nowrap" },
          cell: (c) => {
            const due = c.getValue();
            if (!due) return <span className="text-muted-foreground">—</span>;
            return <span className={c.row.original.status === "Overdue" ? "font-medium text-destructive" : undefined}>{shortDate(due)}</span>;
          },
        }),
        col.accessor("open", {
          header: "Open balance",
          sortFn: "basic",
          meta: { align: "right", label: "Open balance" },
          cell: (c) => (c.getValue() === null ? <span className="text-muted-foreground">—</span> : <MoneyCell minor={c.getValue()} currency={c.row.original.currency} />),
        }),
      );
    list.push(
      col.accessor("status", { header: "Status", meta: { label: "Status" }, cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        // Pinned to the right edge, so pay / receive stay in reach when a wide list scrolls sideways.
        meta: { align: "right", className: "sticky right-0 z-[1] bg-card shadow-[-10px_0_10px_-10px_rgb(15_23_42/0.18)] [th&]:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))]" }, cell: (c) => <RowActions S={S} d={c.row.original.doc} /> }),
    );
    return list;
  }, [S, p.balances, p.party, p.partyLabel, p.types.length]);

  // Bill and invoice lists add Due date and Open balance; the memo moves to column settings so Action stays in view.
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.id, pageSize: 50, selectable: true, hidden: p.balances ? (p.types.length > 1 ? ["memo", "due"] : ["memo"]) : undefined });
  const statuses = p.balances ? [...STATUSES, "Open", "Partially paid", "Overdue", "Paid"] : STATUSES;
  const partyOptions = S.parties.filter((x) => S.documents.some((d) => d.party === x.id && p.types.includes(d.type)));
  const activeFilters = (status !== "all" ? 1 : 0) + (party !== "all" ? 1 : 0);
  const primary = p.create?.[0];

  const csv = () =>
    exportCsv(
      p.csvName ?? `crossy-${p.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`,
      ["Date", "Type", "No.", p.partyLabel ?? "Payee", "Memo", "Currency", "Amount", ...(p.balances ? ["Due date", "Open balance"] : []), "Status"],
      rows.map((r) => [r.date, r.type, r.number, r.party, r.memo, r.currency, (r.amount / 100).toFixed(2), ...(p.balances ? [r.due ?? "", r.open === null ? "" : (r.open / 100).toFixed(2)] : []), r.status]),
    );

  const body = (
    <>
      {p.summary}
      <FilterBar onExport={csv} onPrint={printPage} settings={<ColumnSettings table={table} />}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="w-44 pl-8 sm:w-56" />
        </div>
        {p.types.length > 1 && (
          <FilterSelect label="Transaction type" value={type} onChange={setType} options={[{ value: "all", label: "All transactions" }, ...p.types.map((t) => ({ value: t, label: labelType(t) }))]} />
        )}
        <FilterPopover
          active={activeFilters}
          onReset={() => {
            setStatus("all");
            setParty("all");
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Status</Label>
            <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All statuses" }, ...statuses.map((s) => ({ value: s, label: s }))]} />
          </div>
          {!p.party && (
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs">{p.partyLabel ?? "Payee"}</Label>
              <FilterSelect label={p.partyLabel ?? "Payee"} value={party} onChange={setParty} options={[{ value: "all", label: "All" }, ...partyOptions.map((x) => ({ value: x.id, label: x.name }))]} />
            </div>
          )}
        </FilterPopover>
        <DateRangeChip value={range} onChange={setRange} />
      </FilterBar>
      <DataTable
        table={table}
        onRowClick={(r) => view(r.id)}
        empty={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileText />
              </EmptyMedia>
              <EmptyTitle>{S.documents.some((d) => p.types.includes(d.type) && (!p.party || d.party === p.party)) ? "No transactions match" : "Nothing here yet"}</EmptyTitle>
              <EmptyDescription>
                {S.documents.some((d) => p.types.includes(d.type)) ? "Change the filters or dates to see more." : `Your ${p.title.toLowerCase()} will appear here.`}
              </EmptyDescription>
            </EmptyHeader>
            {primary && <Button onClick={() => create(primary.type, undefined)}>{primary.label}</Button>}
          </Empty>
        }
      />
    </>
  );

  if (p.embedded) return <div className="flex flex-col gap-4">{body}</div>;
  return (
    <ScreenFrame>
      <PageHeader
        crumbs={p.crumbs}
        title={p.title}
        description={p.description}
        actions={p.actions}
        primary={
          primary &&
          (p.create!.length > 1 ? (
            <SplitButton label={primary.label} onClick={() => create(primary.type)} items={p.create!.slice(1).map((c) => ({ label: c.label, onSelect: () => create(c.type) }))} />
          ) : (
            <Button onClick={() => create(primary.type)}>{primary.label}</Button>
          ))
        }
      />
      {body}
    </ScreenFrame>
  );
}

/** A clickable summary tile above a list (QBO "money bar"); `active` highlights the chosen filter. */
/** Money tile (Stitch design): coloured label, large figure, status icon on the right. `tone` keeps the old border-t-* names. */
export function SummaryTile({ label, value, sub, active, onClick, tone }: { label: string; value: ReactNode; sub?: ReactNode; active?: boolean; onClick?: () => void; tone?: string }) {
  const kind = tone?.includes("destructive") ? "bad" : tone?.includes("emerald") ? "good" : tone?.includes("navy") ? "plain" : "wait";
  const style = {
    bad: { text: "text-destructive", icon: "bg-danger-soft text-destructive", Icon: Clock3 },
    good: { text: "text-success", icon: "bg-success-soft text-success", Icon: CircleCheck },
    wait: { text: "text-warning", icon: "bg-warning-soft text-warning", Icon: Hourglass },
    plain: { text: "text-muted-foreground", icon: "bg-accent text-accent-foreground", Icon: Hash },
  }[kind];
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick, "aria-pressed": active } : {})}
      className={
        "group flex min-w-0 items-center justify-between gap-3 rounded-xl border bg-card px-4 py-4 text-left shadow-card outline-none transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring " +
        (onClick ? "hover:-translate-y-px hover:border-primary/30 hover:shadow-md " : "") +
        (active ? "border-primary ring-2 ring-primary/20" : "")
      }
    >
      <span className="flex min-w-0 flex-col gap-1">
        <span className={"truncate text-xs font-semibold " + style.text}>{label}</span>
        <span className="truncate text-xl font-bold tracking-tight tabular-nums">{value}</span>
        {sub && <span className="truncate text-xs text-muted-foreground">{sub}</span>}
      </span>
      <span className={"flex size-10 shrink-0 items-center justify-center rounded-full " + style.icon} aria-hidden>
        <style.Icon className="size-5" />
      </span>
    </Tag>
  );
}
