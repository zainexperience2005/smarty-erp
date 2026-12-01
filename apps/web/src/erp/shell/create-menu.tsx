"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useErpActions } from "../actions";
import { useUI } from "../ui/feedback";
import { useTasksPanel } from "./tasks-panel";
import { PartyForm } from "../dialogs/lists";
import { isCreateOff, useVisibility } from "./visibility";

type Item = { label: string; type?: string; party?: "Customer" | "Supplier"; href?: string; task?: boolean };

/**
 * QBO "+ Create" menu (CLAUDE.md §3.3) in QBO's order, limited to what Crossy supports. Crossy-only
 * steps (Delivery, Supplier quotation) sit next to their cycle. Team, Projects and
 * Stock adjustment appear when their phase adds them.
 */
export const CREATE_COLUMNS: { title: string; items: Item[] }[] = [
  {
    title: "Customers",
    items: [
      { label: "Invoice", type: "Invoice" },
      { label: "Receive payment", type: "Receipt" },
      { label: "Statement", href: "/app/reports/customer-statement" },
      { label: "Estimate", type: "Sales quotation" },
      { label: "Sales order", type: "Sales order" },
      { label: "Delivery", type: "Delivery" },
      { label: "Credit note", type: "Customer credit" },
      { label: "Sales receipt", type: "Sales receipt" },
      { label: "Refund receipt", type: "Refund receipt" },
      { label: "Delayed credit", type: "Delayed credit" },
      { label: "Delayed charge", type: "Delayed charge" },
      { label: "Proposal", href: "/app/proposals/new" },
      { label: "Add customer", party: "Customer" },
    ],
  },
  {
    title: "Suppliers",
    items: [
      { label: "Expense", type: "Expense" },
      { label: "Cheque", type: "Cheque" },
      { label: "Bill", type: "Bill" },
      { label: "Pay bills", type: "Payment" },
      { label: "Purchase order", type: "Order" },
      { label: "Item receipt", type: "Acceptance" },
      { label: "Supplier quotation", type: "Supplier quotation" },
      { label: "Supplier credit", type: "Supplier credit" },
      { label: "Credit card credit", type: "Credit card credit" },
      { label: "Add supplier", party: "Supplier" },
    ],
  },
  {
    title: "Other",
    items: [
      { label: "Task", task: true },
      { label: "Bank deposit", type: "Bank deposit" },
      { label: "Transfer", type: "Transfer" },
      { label: "Journal entry", type: "Journal" },
      { label: "Pay down credit card", type: "Pay down credit card" },
      { label: "Add product/service", href: "/app/productsandservices?new=1" },
    ],
  },
];

/** The columns of links; `onDone` closes whatever holds the menu. */
export function CreateMenuContent({ onDone }: { onDone?: () => void }) {
  const { create } = useErpActions();
  const { dialog } = useUI();
  const router = useRouter();
  const showTasks = useTasksPanel();
  const { v } = useVisibility();
  const pick = (it: Item) => {
    onDone?.();
    if (it.task) showTasks("ongoing");
    else if (it.href) router.push(it.href);
    else if (it.type) create(it.type);
    else if (it.party) dialog(`Add ${it.party.toLowerCase()}`, <PartyForm type={it.party} />, { size: "sm" });
  };
  return (
    <nav aria-label="Create" className="grid gap-x-8 gap-y-5 sm:grid-cols-3">
      {CREATE_COLUMNS.map((col) => ({ ...col, items: col.items.filter((it) => !isCreateOff(v, it)) })).filter((col) => col.items.length).map((col) => (
        <section key={col.title} className="min-w-40">
          <h2 className="mb-1.5 px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{col.title}</h2>
          <ul className="flex flex-col">
            {col.items.map((it) => (
              <li key={it.label}>
                <button
                  type="button"
                  onClick={() => pick(it)}
                  className="w-full rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {it.label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

/** "+ Create" popover; `children` is the trigger's content (the rail button, or the top-bar button on mobile). */
export function CreateMenu({ children, className, side = "right" }: { children: ReactNode; className?: string; side?: "right" | "bottom" }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={className} title="Create">
        {children}
      </PopoverTrigger>
      <PopoverContent side={side} align="start" sideOffset={8} className="w-auto max-w-[calc(100vw-1.5rem)] p-4">
        <CreateMenuContent onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
