"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable, FilterBar, MoneyCell, PageHeader, StatusBadge, kitColumns, useDataTable, printPage } from "../kit";
import { DialogForm, SelectInput, TextInput, type Option } from "../kit/fields";
import type { Account, ErpData, Item, ItemType } from "../lib/types";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const TYPE_LABELS: Record<ItemType, string> = { service: "Service", "non-stock": "Non-stock", stock: "Stock" };
const TYPE_OPTIONS: Option[] = Object.entries(TYPE_LABELS);

function ItemForm({ accounts, item }: { accounts: Account[]; item?: Item }) {
  const mutate = useMutate();
  const accountOptions = (type: string, selected?: string | null): Option[] => [
    ["", "No account"],
    ...accounts
      .filter((account) => account.type === type && (account.active || account.id === selected))
      .map((account): Option => [account.id, `${account.id} · ${account.name}${account.active ? "" : " (inactive)"}`]),
  ];

  return (
    <DialogForm
      onSubmit={(values) => mutate(
        {
          ...values,
          action: "saveItem",
          id: item?.id,
          sales_price: values.sales_price || "0",
          purchase_cost: values.purchase_cost || "0",
          active: values.active === "active",
        },
        { success: item ? "Item updated" : "Item added" },
      )}
      submitLabel="Save item"
    >
      <TextInput label="Name" name="name" defaultValue={item?.name} required autoFocus />
      <TextInput label="SKU" name="sku" defaultValue={item?.sku ?? ""} />
      <SelectInput label="Type" name="type" options={TYPE_OPTIONS} defaultValue={item?.type ?? "service"} />
      <SelectInput label="Status" name="active" options={[["active", "Active"], ["inactive", "Inactive"]]} defaultValue={item?.active === false ? "inactive" : "active"} />
      <TextInput label="Sales price (PKR)" name="sales_price" type="number" defaultValue={item ? (item.sales_price / 100).toFixed(2) : ""} placeholder="0.00" />
      <TextInput label="Purchase cost (PKR)" name="purchase_cost" type="number" defaultValue={item ? (item.purchase_cost / 100).toFixed(2) : ""} placeholder="0.00" />
      <SelectInput label="Income account" name="income_account" options={accountOptions("Revenue", item?.income_account)} defaultValue={item?.income_account ?? ""} />
      <SelectInput label="Expense account" name="expense_account" options={accountOptions("Expense", item?.expense_account)} defaultValue={item?.expense_account ?? ""} />
    </DialogForm>
  );
}

export function ProductsScreen() {
  return <WithData resources={["items"]}>{(S) => <ProductsList items={S.items} accounts={S.accounts} />}</WithData>;
}

function ProductsList({ items, accounts }: Pick<ErpData, "items" | "accounts">) {
  const { dialog } = useUI();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");

  const openForm = useCallback((item?: Item) => {
    dialog(item ? "Edit item" : "New item", <ItemForm accounts={accounts} item={item} />);
  }, [accounts, dialog]);

  // "+ Create › Add product/service" links here with ?new=1: open the form once, then drop the flag.
  const wantsNew = useSearchParams().get("new") === "1";
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!wantsNew) return;
    openForm();
    router.replace(pathname);
  }, [wantsNew, openForm, router, pathname]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) =>
      (status === "all" || item.active === (status === "active")) &&
      (item.name.toLowerCase().includes(query) || (item.sku ?? "").toLowerCase().includes(query)),
    );
  }, [items, search, status]);

  const columns = useMemo(() => {
    const col = kitColumns<Item>();
    return [
      col.accessor("name", {
        header: "Name",
        cell: ({ row, getValue }) => (
          <button type="button" className="font-medium hover:underline focus-visible:underline" onClick={() => openForm(row.original)}>
            {getValue()}
          </button>
        ),
      }),
      col.accessor("sku", { header: "SKU", cell: (c) => c.getValue() || "—" }),
      col.accessor("type", { header: "Type", cell: (c) => TYPE_LABELS[c.getValue()] }),
      col.accessor("sales_price", { header: "Sales price (PKR)", sortFn: "basic", meta: { align: "right" }, cell: (c) => <MoneyCell minor={c.getValue()} showCurrency={false} /> }),
      col.accessor("purchase_cost", { header: "Purchase cost (PKR)", sortFn: "basic", meta: { align: "right" }, cell: (c) => <MoneyCell minor={c.getValue()} showCurrency={false} /> }),
      col.accessor("active", { header: "Status", cell: (c) => <StatusBadge status={c.getValue() ? "Active" : "Inactive"} /> }),
      col.display({
        id: "action",
        header: "Action",
        cell: ({ row }) => (
          <Button variant="ghost" size="sm" aria-label={`Edit ${row.original.name}`} onClick={() => openForm(row.original)}>Edit</Button>
        ),
      }),
    ];
  }, [openForm]);

  const table = useDataTable({ data: rows, columns, getRowId: (item) => item.id });

  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[{ label: "Sales", href: "/app/salesoverview" }, { label: "Products & services" }]}
        title="Products & services"
        primary={<Button onClick={() => openForm()}><Plus aria-hidden /> New item</Button>}
      />
      <FilterBar onPrint={printPage}>
        <div className="relative w-full sm:w-60">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
          <Input aria-label="Search items" placeholder="Search by name or SKU" className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <SelectInput label="Status" className="[&>label]:sr-only" options={[["all", "All statuses"], ["active", "Active"], ["inactive", "Inactive"]]} value={status} onChange={(e) => setStatus(e.target.value)} />
      </FilterBar>
      <DataTable table={table} empty={items.length ? "No items match your filters." : "No products or services yet."} />
    </ScreenFrame>
  );
}
