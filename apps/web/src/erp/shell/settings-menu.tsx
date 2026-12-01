"use client";

import Link from "next/link";
import { useState } from "react";
import { Settings } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useVisibility } from "./visibility";
import { useCompanies } from "./company-switcher";

type Entry = { label: string; href: string; owner?: boolean; /** CEO only. */ ceo?: boolean };

/** QBO Settings gear menu (CLAUDE.md §3.5), limited to what Crossy has. */
const COLUMNS: { title: string; items: Entry[] }[] = [
  {
    title: "Your company",
    items: [
      { label: "Account and settings", href: "/app/settings/company" },
      { label: "Connector settings", href: "/app/settings/connector", ceo: true },
      { label: "Agent incidents", href: "/app/agent/incidents", owner: true },
      { label: "Agent settings", href: "/app/agent/settings", owner: true },
      { label: "Apps", href: "/app/settings/apps" },
      { label: "Chart of accounts", href: "/app/chartofaccounts" },
      { label: "Accounting settings", href: "/app/settings/accounting" },
    ],
  },
  {
    title: "Lists",
    items: [
      { label: "Products & services", href: "/app/productsandservices" },
      { label: "Customers", href: "/app/customers" },
      { label: "Suppliers", href: "/app/suppliers" },
      { label: "Currencies and exchange rates", href: "/app/settings/currencies" },
      { label: "Rules", href: "/app/rules" },
      { label: "Recurring transactions", href: "/app/recurring" },
      { label: "Attachments", href: "/app/attachments" },
    ],
  },
  {
    title: "Tools",
    items: [
      { label: "Reclassify transactions", href: "/app/reclassify", owner: true },
      { label: "Import bank transactions", href: "/app/banking" },
      { label: "Reconcile", href: "/app/reconcile" },
      { label: "Export data", href: "/app/settings/tools" },
      { label: "Budgeting", href: "/app/budgets" },
      { label: "Audit log", href: "/app/settings/audit-log" },
      { label: "Connector audit log", href: "/app/settings/connector-log", ceo: true },
      { label: "Deleted entries", href: "/app/settings/tools" },
    ],
  },
  {
    title: "Profile",
    items: [{ label: "Your login activity", href: "/app/settings/company#login-activity" }],
  },
];

export function SettingsMenu({ className, isOwner }: { className?: string; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const { off } = useVisibility();
  const isCeo = useCompanies().data?.globalRole === "ceo";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={className} aria-label="Settings">
        <Settings className="size-[18px]" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-auto max-w-[calc(100vw-1.5rem)] p-4">
        <nav aria-label="Settings" className="grid grid-cols-2 gap-x-8 gap-y-5 md:grid-cols-4">
          {COLUMNS.map((col) => (
            <section key={col.title} className="min-w-36">
              <h2 className="mb-1.5 px-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{col.title}</h2>
              <ul className="flex flex-col">
                {col.items
                  .filter((i) => (!i.owner || isOwner) && (!i.ceo || isCeo) && !off(i.href.slice(5).split(/[?#]/)[0]))
                  .map((i) => (
                    <li key={i.label}>
                      <Link
                        href={i.href}
                        onClick={() => setOpen(false)}
                        className="block rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {i.label}
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </nav>
      </PopoverContent>
    </Popover>
  );
}
