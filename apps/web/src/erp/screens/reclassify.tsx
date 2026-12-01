"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "../kit";
import { SelectInput, TextInput } from "../kit/fields";
import { fmt, labelType } from "../lib/format";
import { MAX_RECLASSIFY_LINES, RECLASSIFY_OFFSET, reclassifiableAccount } from "../lib/reclassify";
import { editTxnPath } from "../lib/txn";
import type { ErpData } from "../lib/types";
import { useMutate } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

export function ReclassifyScreen() {
  return <WithData resources={["documents", "ledger", "periods"]}>{(data) => <ReclassifyForm data={data} />}</WithData>;
}

function ReclassifyForm({ data }: { data: ErpData }) {
  const mutate = useMutate();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const accounts = data.accounts.filter(reclassifiableAccount);
  const source = accounts.find((account) => account.id === from);
  const documents = new Map(data.documents.filter((doc) => doc.status === "Posted").map((doc) => [doc.id, doc]));
  const closed = new Set(data.periods.filter((period) => period.closed).map((period) => period.month));
  const ids = new Set(data.ledger.map((line) => line.id));
  const query = search.trim().toLowerCase();
  const rows = data.ledger.flatMap((line) => {
    if (line.account !== from || line.id.endsWith(RECLASSIFY_OFFSET) || ids.has(line.id + RECLASSIFY_OFFSET)) return [];
    if ((start && line.date < start) || (end && line.date > end)) return [];
    const doc = documents.get(line.document);
    if (!doc || (query && ![doc.number, labelType(doc.type), doc.data.description, doc.data.memo].some((field) => field?.toLowerCase().includes(query)))) return [];
    return [{ line, doc, locked: closed.has(line.date.slice(0, 7)) }];
  }).sort((a, b) => b.line.date.localeCompare(a.line.date));
  const chosen = rows.filter(({ line, locked }) => !locked && selected.includes(line.id)).map(({ line }) => line.id);
  const available = rows.filter((row) => !row.locked).slice(0, MAX_RECLASSIFY_LINES);
  const options = accounts.map((account): [string, string] => [account.id, `${account.id} · ${account.name}${account.active ? "" : " (inactive)"}`]);
  const targets = options.filter(([id]) => accounts.some((account) => account.id === id && account.active && account.type === source?.type && id !== from));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !chosen.length || !to || !reason.trim()) return;
    setSaving(true);
    try {
      const result = await mutate({ action: "reclassify", lines: chosen, from, to, reason }, { success: `Reclassified ${chosen.length} posting ${chosen.length === 1 ? "line" : "lines"}` });
      if (result) {
        setSelected([]);
        setReason("");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScreenFrame wide>
      <PageHeader title="Reclassify transactions" crumbs={[{ label: "Tools", href: "/app/settings/tools" }, { label: "Reclassify transactions" }]} />
      {data.currentUser.isOwner ? (
        <form onSubmit={submit} className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <SelectInput label="Source account" value={from} options={[["", "Choose an account"], ...options]} onChange={(e) => { setFrom(e.target.value); setTo(""); setSelected([]); }} />
            <TextInput label="From date" type="date" value={start} onChange={(e) => { setStart(e.target.value); setSelected([]); }} />
            <TextInput label="To date" type="date" value={end} min={start || undefined} onChange={(e) => { setEnd(e.target.value); setSelected([]); }} />
            <TextInput label="Search transactions" type="search" value={search} onChange={(e) => { setSearch(e.target.value); setSelected([]); }} />
          </div>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
              <span className="text-sm text-muted-foreground">{chosen.length} selected · {rows.length} posting lines</span>
              <Button type="button" variant="ghost" size="sm" disabled={saving || !available.length} onClick={() => setSelected(chosen.length ? [] : available.map(({ line }) => line.id))}>
                {chosen.length ? "Clear selection" : available.length === MAX_RECLASSIFY_LINES ? "Select first 100" : "Select available"}
              </Button>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead><span className="sr-only">Select</span></TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Transaction</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Game / project</TableHead>
                  <TableHead className="text-right">Debit (PKR)</TableHead>
                  <TableHead className="text-right">Credit (PKR)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ line, doc, locked }) => (
                  <TableRow key={line.id}>
                    <TableCell>
                      <input type="checkbox" className="size-4 accent-primary" aria-label={`Select posting on ${doc.number}`} checked={selected.includes(line.id)}
                        disabled={saving || locked || (chosen.length >= MAX_RECLASSIFY_LINES && !selected.includes(line.id))}
                        onChange={(e) => setSelected(e.target.checked ? [...selected, line.id] : selected.filter((id) => id !== line.id))} />
                    </TableCell>
                    <TableCell>{line.date}{locked && <span className="ml-2 text-xs text-muted-foreground">Closed</span>}</TableCell>
                    <TableCell><Link className="font-medium text-brand-dark hover:underline" href={editTxnPath(doc.type, doc.id)}>{doc.number}</Link></TableCell>
                    <TableCell>{labelType(doc.type)}</TableCell>
                    <TableCell>{line.game || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{line.debit ? fmt(line.debit) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{line.credit ? fmt(line.credit) : "—"}</TableCell>
                  </TableRow>
                ))}
                {!rows.length && <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">{from ? "No posted lines match these filters." : "Choose an income or expense account to find posted lines."}</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
          <div className="grid items-end gap-3 rounded-lg border bg-card p-4 md:grid-cols-[1fr_1fr_auto]">
            <SelectInput label="Destination account" value={to} options={[["", "Choose an account"], ...targets]} onChange={(e) => setTo(e.target.value)} disabled={saving || !targets.length} required />
            <TextInput label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} disabled={saving} required />
            <Button type="submit" disabled={saving || !chosen.length || !to || !reason.trim()}>{saving ? "Applying…" : "Apply reclassification"}</Button>
          </div>
        </form>
      ) : <p className="text-sm text-muted-foreground">Only an owner can reclassify transactions.</p>}
    </ScreenFrame>
  );
}
