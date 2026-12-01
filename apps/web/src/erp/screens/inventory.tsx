"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHeader, FilterBar, printPage } from "../kit";
import { DialogForm, SelectInput, TextInput, type Option } from "../kit/fields";
import { SectionTitle, SimpleTable } from "../kit/simple-table";
import { download, fmt, money, today } from "../lib/format";
import { displayStockQuantity, openPurchaseOrders, stockBalances } from "../lib/inventory";
import { editTxnPath } from "../lib/txn";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

export function InventoryScreen() {
  const { dialog } = useUI();
  const mutate = useMutate();
  const adjust = (options: Option[]) => dialog(
    "Adjust stock",
    <DialogForm onSubmit={async (values) => {
      await mutate({ ...values, action: "recordStockAdjustment" }, { success: "Stock adjusted" });
    }}>
      <SelectInput name="item" label="Stock item" options={options} required />
      <TextInput name="date" label="Date" type="date" defaultValue={today()} max={today()} required />
      <TextInput name="quantity" label="Quantity change" type="number" step="0.000001" hint="Use a negative number to remove stock." required />
      <TextInput name="unitCost" label="Unit cost (PKR)" type="number" step="0.01" min="0" hint="Required when adding stock." />
      <TextInput name="reason" label="Reason" maxLength={300} required />
    </DialogForm>,
  );

  return <WithData resources={["items", "documents", "stockAdjustments"]}>{({ items, documents, stockAdjustments, currentUser, parties }) => {
    const balances = stockBalances(items, documents, stockAdjustments);
    const stock = items.filter(({ type }) => type === "stock");
    const suppliers = new Map(parties.map(({ id, name }) => [id, name]));
    const orders = openPurchaseOrders(documents);
    const names = new Map(stock.map(({ id, name }) => [id, name]));
    const options = stock.filter(({ active }) => active).map(({ id, name }): Option => [id, name]);
    const missingLines = documents.some((doc) =>
      ((doc.type === "Acceptance" && ["Approved", "Posted"].includes(doc.status)) || (doc.type === "Invoice" && doc.status === "Posted")) &&
      !doc.document_lines?.length,
    );
    const worksheet = () => {
      const escape = (value: string) => {
        const safe = /^[\s\t]*[=+@-]/.test(value) ? "'" + value : value;
        return `"${safe.replaceAll('"', '""')}"`;
      };
      const rows = stock.map(({ id, name, sku }) => [name, sku ?? "", displayStockQuantity(balances.get(id)?.quantity ?? 0n), ""]);
      download("physical-inventory.csv", [["Item", "SKU", "On hand", "Physical count"], ...rows].map((row) => row.map(escape).join(",")).join("\r\n"), "text/csv");
    };
    return (
      <ScreenFrame>
        <PageHeader title="Inventory" description="Stock on hand from approved item receipts, posted invoices, and stock adjustments."
          actions={<Button variant="outline" disabled={!stock.length} onClick={worksheet}>Physical count worksheet</Button>}
          primary={currentUser.isOwner && <Button disabled={!options.length} onClick={() => adjust(options)}>Adjust stock</Button>} />
        <FilterBar onPrint={printPage} />
        {missingLines && <p className="text-sm text-muted-foreground">Older receipts and invoices without item lines are excluded. Use a physical count to reconcile opening stock.</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          {(
            [
              ["Stock items", stock.length, "bg-accent text-primary"],
              ["In stock", stock.filter(({ id }) => (balances.get(id)?.quantity ?? 0n) > 0n).length, "bg-success-soft text-success"],
              ["Out of stock or short", stock.filter(({ id }) => (balances.get(id)?.quantity ?? 0n) <= 0n).length, "bg-danger-soft text-destructive"],
            ] as const
          ).map(([label, n, tone]) => (
            <div key={label} className="flex items-center justify-between rounded-xl border bg-card p-4 shadow-card">
              <span className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
                <span className="text-2xl font-bold tabular-nums">{n}</span>
              </span>
              <span className={"size-3 rounded-full " + tone.split(" ")[0]} aria-hidden />
            </div>
          ))}
        </div>
        <SimpleTable cols={["Item", "SKU", "On hand", "Status", "FIFO value"]} rows={stock.map(({ id, name, sku }) => {
          const balance = balances.get(id);
          const value = balance?.value;
          const quantity = balance?.quantity ?? 0n;
          const status = quantity < 0n ? "Short" : quantity === 0n ? "Out of stock" : "In stock";
          return [
            <span key="n" className="font-medium">{name}</span>,
            <span key="s" className="font-mono text-[13px] text-muted-foreground">{sku ?? "—"}</span>,
            <span key="q" className="font-semibold tabular-nums">{displayStockQuantity(quantity)}</span>,
            <span key="st" className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold " + (quantity > 0n ? "bg-success-soft text-success" : quantity === 0n ? "bg-warning-soft text-warning" : "bg-danger-soft text-destructive")}>
              <span className="size-1.5 rounded-full bg-current" aria-hidden />
              {status}
            </span>,
            value == null ? "Unavailable" : value <= BigInt(Number.MAX_SAFE_INTEGER) ? money(Number(value)) : `PKR ${value / 100n}.${(value % 100n).toString().padStart(2, "0")}`];
        })} />
        <SectionTitle>Open purchase orders</SectionTitle>
        <SimpleTable cols={["Order", "Date", "Supplier", "Ordered value", "Unreceived value"]} empty="No open purchase orders." rows={orders.map(({ order, remaining }) => [
          <Link key={order.id} className="font-mono text-[13px] font-medium text-primary hover:underline" href={editTxnPath(order.type, order.id)}>{order.number}</Link>,
          order.date, suppliers.get(order.party ?? "") ?? "—", `${order.currency} ${fmt(order.amount)}`, `${order.currency} ${fmt(remaining)}`,
        ])} />
        <SectionTitle>Stock adjustments</SectionTitle>
        <SimpleTable cols={["Date", "Item", "Quantity change", "Reason"]} rows={stockAdjustments.map((entry) => [
          entry.date, names.get(entry.item) ?? entry.item, entry.quantity, entry.reason,
        ])} />
      </ScreenFrame>
    );
  }}</WithData>;
}
