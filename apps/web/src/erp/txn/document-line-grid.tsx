"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MAX_DOCUMENT_LINES, lineAmount, lineAccountType, type DocumentLineInput } from "../lib/document-lines";
import { fmt } from "../lib/format";
import type { ErpData } from "../lib/types";
import { ProjectSelect } from "./project-select";
import { SelectInput, TextInput, type Option } from "../kit/fields";

export type EditableLine = Omit<DocumentLineInput, "item"> & { item: string; key: string };

export function newLine(account = "", values: Partial<Omit<EditableLine, "key">> = {}): EditableLine {
  return { item: "", description: "", quantity: "1", rate: "", account, game: "", ...values, key: crypto.randomUUID() };
}

export function editableLineAmount(line: EditableLine): number | undefined {
  return /^\d+(\.\d{1,2})?$/.test(line.rate) ? lineAmount(line.quantity, Math.round(Number(line.rate) * 100)) : undefined;
}

export function DocumentLineGrid({
  S, type, currency, rows, onChange,
}: {
  S: ErpData;
  type: string;
  currency: string;
  rows: EditableLine[];
  onChange: (rows: EditableLine[]) => void;
}) {
  const category = lineAccountType(type);
  const accounts = S.accounts.filter((a) => a.active && a.type === category);
  const defaultAccount = accounts.find((a) => a.id === (category === "Revenue" ? "4000" : "5000"))?.id ?? "";
  const accountOptions: Option[] = [["", "Choose account"], ...accounts.map((a): Option => [a.id, `${a.id} · ${a.name}`])];
  const update = (key: string, patch: Partial<EditableLine>) => onChange(rows.map((row) => row.key === key ? { ...row, ...patch } : row));
  const chooseItem = (row: EditableLine, id: string) => {
    const item = S.items.find((entry) => entry.id === id);
    if (!item) return update(row.key, { item: "" });
    const income = category === "Revenue";
    const account = income ? item.income_account : item.expense_account;
    // Catalog prices are in PKR. A foreign-currency line needs a rate in that currency.
    update(row.key, {
      item: id,
      description: item.name,
      account: account && accounts.some((entry) => entry.id === account) ? account : row.account,
      rate: currency === "PKR" ? ((income ? item.sales_price : item.purchase_cost) / 100).toFixed(2) : "",
    });
  };

  return (
    <section className="mt-6 min-w-0 space-y-3" aria-labelledby="document-lines-title">
      <h2 id="document-lines-title" className="text-base font-semibold">Products &amp; services</h2>
      <div className="rounded-lg border">
        <Table className="min-w-[980px]">
          <TableHeader>
            <TableRow>{["Item", "Description", "Qty", "Rate", "Amount", "Account", "Project", ""].map((title, index) => (
              <TableHead key={title || "actions"} className={index === 4 ? "text-right" : ""}>{title}</TableHead>
            ))}</TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const label = (name: string) => `${name} for line ${index + 1}`;
              const hideLabel = "[&>label]:sr-only";
              const amount = editableLineAmount(row);
              return (
                <TableRow key={row.key}>
                  <TableCell className="w-44">
                    <SelectInput label={label("Item")} className={hideLabel} value={row.item} options={[
                      ["", "Custom line"],
                      ...S.items.filter((item) => item.active || item.id === row.item).map((item): Option => [item.id, item.name]),
                    ]} onChange={(e) => chooseItem(row, e.target.value)} />
                  </TableCell>
                  <TableCell>
                    <TextInput label={label("Description")} className={hideLabel} value={row.description} required onChange={(e) => update(row.key, { description: e.target.value })} />
                  </TableCell>
                  <TableCell className="w-24">
                    <TextInput label={label("Quantity")} className={hideLabel} value={row.quantity} required inputMode="decimal" pattern="[0-9]{1,12}(\.[0-9]{1,6})?" onChange={(e) => update(row.key, { quantity: e.target.value })} />
                  </TableCell>
                  <TableCell className="w-24">
                    <TextInput label={label("Rate")} className={hideLabel} type="number" value={row.rate} required onChange={(e) => update(row.key, { rate: e.target.value })} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{amount === undefined ? "—" : fmt(amount)}</TableCell>
                  <TableCell className="w-48">
                    <SelectInput label={label("Account")} className={hideLabel} value={row.account} required options={accountOptions} onChange={(e) => update(row.key, { account: e.target.value })} />
                  </TableCell>
                  <TableCell className="w-32">
                    <ProjectSelect label={label("Project")} projects={S.projects} className={hideLabel} value={row.game} onChange={(e) => update(row.key, { game: e.target.value })} />
                  </TableCell>
                  <TableCell>
                    <Button type="button" variant="ghost" size="icon-sm" disabled={rows.length === 1} aria-label={label("Remove")} onClick={() => onChange(rows.filter((entry) => entry.key !== row.key))}>
                      <Trash2 aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <Button type="button" variant="outline" disabled={rows.length >= MAX_DOCUMENT_LINES} onClick={() => onChange([...rows, newLine(defaultAccount)])}>
        <Plus aria-hidden /> Add line
      </Button>
    </section>
  );
}
