import { Users, UserCog, FolderKanban, ChartColumn, Contact, HandCoins, House, Landmark, Package, Receipt, Sparkles, type LucideIcon } from "lucide-react";

/**
 * One navigation config for the icon rail and the app sidebar (CLAUDE.md §3.2 / §4).
 * Paths are under /app and must exist in routes.ts.
 */
export type NavItem = { label: string; path: string; /** Shown to owners only (admin pages). */ owner?: true; /** Shown to the CEO only. */ ceo?: true };
export type NavApp = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Shown as its own rail icon in the "Pinned" section. */
  pinned?: boolean;
  /** Tailwind classes for the small coloured app icon tile in the sidebar. */
  tone: string;
  items: NavItem[];
};

export const NAV: NavApp[] = [
  {
    id: "accounting",
    label: "Accounting",
    icon: Landmark,
    pinned: true,
    tone: "bg-[#e7f0ff] text-[#1f5bd1]",
    items: [
      { label: "Bank transactions", path: "banking" },
      { label: "Receipts", path: "attachments" },
      { label: "Reconcile", path: "reconcile" },
      { label: "Rules", path: "rules" },
      { label: "Chart of accounts", path: "chartofaccounts" },
      { label: "Recurring transactions", path: "recurring" },
      { label: "Journal entries", path: "journal" },
    ],
  },
  {
    id: "expenses",
    label: "Expenses & Bills",
    icon: Receipt,
    pinned: true,
    tone: "bg-[#eef2ff] text-[#4338ca]",
    items: [
      { label: "Expense transactions", path: "expenses" },
      { label: "Suppliers", path: "suppliers" },
      { label: "Bills", path: "bills" },
      { label: "Mileage", path: "mileage" },
      { label: "Bill payments", path: "billpayments" },
      { label: "Supplier quotations", path: "quotations" },
      { label: "Purchase cycle", path: "purchases" },
    ],
  },
  {
    id: "sales",
    label: "Sales",
    icon: HandCoins,
    pinned: true,
    tone: "bg-[#e6f6ef] text-[#17734f]",
    items: [
      { label: "Overview", path: "salesoverview" },
      { label: "Sales transactions", path: "sales" },
      { label: "Invoices", path: "invoices" },
      { label: "Sales orders", path: "salesorders" },
      { label: "Deliveries", path: "deliveries" },
      { label: "Payments received", path: "receipts" },
      { label: "Credit notes", path: "creditnotes" },
      { label: "Products & services", path: "productsandservices" },
    ],
  },
  {
    id: "customers",
    label: "Customer Hub",
    icon: Contact,
    tone: "bg-[#f1ecff] text-[#5b3fc4]",
    items: [
      { label: "Overview", path: "customer-hub" },
      { label: "Customers", path: "customers" },
      { label: "Leads", path: "leads" },
      { label: "Opportunities", path: "opportunities" },
      { label: "Estimates", path: "estimates" },
      { label: "Proposals", path: "proposals" },
      { label: "Contracts", path: "contracts" },
      { label: "Appointments", path: "appointments" },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    icon: Package,
    tone: "bg-[#fff7e0] text-[#8a5a00]",
    items: [
      { label: "Inventory", path: "inventory" },
      { label: "Purchase orders", path: "purchaseorders" },
      { label: "Item receipts", path: "itemreceipts" },
      { label: "Sales orders", path: "salesorders" },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: ChartColumn,
    tone: "bg-[#e8f7fb] text-[#0e6f86]",
    items: [
      { label: "Standard reports", path: "reports" },
      { label: "Custom reports", path: "customreports" },
      { label: "Management reports", path: "managementreports" },
      { label: "KPIs", path: "kpis" },
      { label: "Dashboards", path: "dashboards" },
      { label: "Cash flow", path: "cashflow" },
      { label: "Budgets", path: "budgets" },
    ],
  },
  {
    id: "team",
    label: "Team",
    icon: Users,
    tone: "bg-[#e7f0ff] text-[#1f5bd1]",
    items: [{ label: "Employees", path: "employees" }, { label: "Time activities", path: "time" }],
  },
  {
    id: "projects",
    label: "Projects",
    icon: FolderKanban,
    tone: "bg-[#e7f0ff] text-[#1f5bd1]",
    items: [{ label: "Projects", path: "projects" }],
  },
  {
    id: "users",
    label: "Users",
    icon: UserCog,
    tone: "bg-[#eef2ff] text-[#4338ca]",
    items: [
      { label: "People", path: "users", owner: true },
      { label: "Add a person", path: "users/add", owner: true },
      { label: "Roles & access", path: "users/roles", owner: true },
      { label: "Sign-in requests", path: "users/requests", owner: true },
      { label: "Sign-in activity", path: "users/activity", owner: true },
      { label: "Connector access", path: "settings/connector", owner: true, ceo: true },
      { label: "Connector audit log", path: "settings/connector-log", owner: true, ceo: true },
    ],
  },
  {
    id: "agent",
    label: "Agent",
    icon: Sparkles,
    tone: "bg-[#eef2ff] text-[#4338ca]",
    items: [
      { label: "Chat", path: "agent" },
      { label: "Runs & usage", path: "agent/runs" },
      { label: "Incidents", path: "agent/incidents", owner: true },
      { label: "Settings", path: "agent/settings", owner: true },
    ],
  },
];

export const HOME = { label: "Home", path: "homepage", icon: House };

/** The sidebar item for an /app path: exact, or its parent list for detail pages (suppliers/<id> → Suppliers). */
export function navPathFor(path: string): string {
  if (NAV.some((a) => a.items.some((i) => i.path === path))) return path;
  const parent = path.split("/").slice(0, -1).join("/");
  return parent && parent !== path ? navPathFor(parent) : path;
}

/** The app whose items include this /app path (first match wins, e.g. salesorders → Sales). */
export function appForPath(path: string): NavApp | undefined {
  const p = navPathFor(path);
  return NAV.find((a) => a.items.some((i) => i.path === p));
}
