"use client";

import { printPage } from "./print";

import { useMemo, useState } from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useErp } from "../lib/api";
import { download, labelType, partyName } from "../lib/format";
import type { Doc } from "../lib/types";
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
  type DateRange,
} from ".";

type Row = { id: string; date: string; number: string; type: string; party: string; amount: number; currency: string; status: string; real: boolean };

const STATUSES = ["Draft", "Submitted", "Approved", "Posted", "Reversed", "Cancelled"];
const TYPES = ["Invoice", "Bill", "Expense", "Journal", "Payment", "Receipt"];

/** 120 fictional rows (never saved) so sorting and paging can be checked on an empty database. */
function sampleRows(): Row[] {
  const parties = ["Arcade Publishing", "Pixel Supply Studio", "Northwind Games", "Lahore Cloud", "Indus Audio"];
  return Array.from({ length: 120 }, (_, i) => {
    const d = new Date(2026, 10, 26 - i * 3);
    return {
      id: `sample-${i}`,
      date: d.toISOString().slice(0, 10),
      number: `SAMPLE-${String(1000 + i)}`,
      type: TYPES[i % TYPES.length],
      party: parties[i % parties.length],
      amount: ((i * 7919) % 500000) * 100 + 99,
      currency: i % 9 === 0 ? "USD" : "PKR",
      status: STATUSES[i % STATUSES.length],
      real: false,
    };
  });
}

const col = kitColumns<Row>();
const columns = [
  col.accessor("date", { header: "Date", sortFn: "text", meta: { label: "Date" } }),
  col.accessor("number", { header: "No.", sortFn: "alphanumeric", meta: { label: "No." }, cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor("type", { header: "Type", meta: { label: "Type" }, cell: (c) => labelType(c.getValue()) }),
  col.accessor("party", { header: "Customer / supplier", meta: { label: "Customer / supplier" } }),
  col.accessor("amount", {
    header: "Amount",
    sortFn: "basic",
    meta: { align: "right", label: "Amount" },
    cell: (c) => <MoneyCell minor={c.getValue()} currency={c.row.original.currency} />,
  }),
  col.accessor("status", { header: "Status", meta: { label: "Status" }, cell: (c) => <StatusBadge status={c.getValue()} /> }),
];

/** Phase 0.4 demo: one list using every piece of the page kit, over real documents (or sample rows). */
export function KitDemo() {
  const { S, ready } = useErp(["documents"]);
  const { view, create: start } = useErpActions();
  const [samples, setSamples] = useState(false);
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [range, setRange] = useState<DateRange>({ preset: "all" });

  const rows = useMemo<Row[]>(() => {
    const real: Row[] = (S?.documents ?? []).map((d: Doc) => ({
      id: d.id,
      date: d.date,
      number: d.number,
      type: d.type,
      party: S ? partyName(S, d.party) : "—",
      amount: d.amount,
      currency: d.currency,
      status: d.status,
      real: true,
    }));
    return (samples ? [...real, ...sampleRows()] : real).filter(
      (r) => (type === "all" || r.type === type) && (status === "all" || r.status === status) && inRange(r.date, range),
    );
  }, [S, samples, type, status, range]);

  const table = useDataTable({ data: rows, columns, selectable: true, getRowId: (r) => r.id, pageSize: 25 });
  const create = () => start("Journal");

  const exportCsv = () => {
    const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [["Date", "No.", "Type", "Party", "Currency", "Amount", "Status"].join(",")].concat(
      rows.map((r) => [r.date, q(r.number), q(labelType(r.type)), q(r.party), r.currency, (r.amount / 100).toFixed(2), r.status].join(",")),
    );
    download("transactions.csv", lines.join("\n"), "text/csv");
  };

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5 p-4 md:p-6">
      <PageHeader
        crumbs={[{ label: "Developer", href: "/app/homepage" }, { label: "Page kit" }]}
        title="All transactions"
        description="Phase 0.4 demo: header, filter bar, data table, money and status cells."
        actions={<Button variant="outline">Run report</Button>}
        primary={
          <SplitButton
            label="New transaction"
            onClick={create}
            items={[
              { label: "Invoice", onSelect: () => start("Invoice") },
              { label: "Bill", onSelect: () => start("Bill") },
              { label: "Expense", onSelect: () => start("Expense") },
              { label: "Journal entry", onSelect: () => start("Journal") },
            ]}
          />
        }
      />

      <FilterBar onExport={exportCsv} onPrint={printPage} settings={<ColumnSettings table={table} />}>
        <FilterSelect
          label="Transaction type"
          value={type}
          onChange={setType}
          options={[{ value: "all", label: "All transactions" }, ...TYPES.map((t) => ({ value: t, label: labelType(t) }))]}
        />
        <FilterPopover active={status === "all" ? 0 : 1} onReset={() => setStatus("all")}>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Status</Label>
            <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All statuses" }, ...STATUSES.map((s) => ({ value: s, label: s }))]} />
          </div>
        </FilterPopover>
        <DateRangeChip value={range} onChange={setRange} />
        <div className="flex items-center gap-2 pl-2">
          <Switch id="kit-samples" checked={samples} onCheckedChange={(v) => setSamples(!!v)} />
          <Label htmlFor="kit-samples" className="text-sm">
            Sample rows
          </Label>
        </div>
      </FilterBar>

      <DataTable
        table={table}
        loading={!ready}
        onRowClick={(r) => r.real && view(r.id)}
        empty={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileText />
              </EmptyMedia>
              <EmptyTitle>No transactions match</EmptyTitle>
              <EmptyDescription>Change the filters, or create your first transaction.</EmptyDescription>
            </EmptyHeader>
            <Button onClick={create}>New transaction</Button>
          </Empty>
        }
      />
    </div>
  );
}
