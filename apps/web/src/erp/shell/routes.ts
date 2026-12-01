import type { Resource } from "../lib/types";

/**
 * Every screen under /app (metadata only; the components are mapped in screens.tsx).
 * A path segment ":id" matches any value, e.g. "suppliers/:id".
 */
export type AppRoute = {
  /** Path under /app, no leading slash. */
  path: string;
  title: string;
  /** Extra words global search should match. */
  keywords?: string;
  /** Datasets the screen reads (prefetched on hover, loaded on open). */
  resources: Resource[];
};

/** A rebuilt screen (component in screens.tsx). */
const screen = (path: string, title: string, resources: Resource[], extra: Partial<AppRoute> = {}): AppRoute => ({ path, title, resources, ...extra });

export const ROUTES: AppRoute[] = [
  screen("companies", "All companies", [], { keywords: "multi company group consolidated ceo dashboard switch" }),
  screen("homepage", "Home", ["documents", "ledger", "allocations", "statements", "matches"], { keywords: "dashboard overview" }),

  // Accounting
  screen("banking", "Bank transactions", ["statements", "matches", "bankCategories", "bankRules", "documents", "ledger"], { keywords: "bank feed csv import categorise match" }),
  screen("attachments", "Receipts & attachments", ["attachments", "documents"], { keywords: "receipts attachments files upload documents scan" }),
  screen("reconcile", "Reconcile", ["reconciliations", "ledger", "matches", "documents"], { keywords: "reconciliation bank statement credit card cleared" }),
  screen("reclassify", "Reclassify transactions", ["documents", "ledger", "periods"], { keywords: "move bulk posting category income expense account" }),
  screen("reconcile/:id", "Reconciliation", ["reconciliations", "ledger", "matches", "documents"]),
  screen("rules", "Rules", ["bankRules", "statements", "matches", "bankCategories", "documents"], { keywords: "bank rules auto categorise automation" }),
  screen("chartofaccounts", "Chart of accounts", ["ledger"], { keywords: "accounts register" }),
  screen("chartofaccounts/:id", "Account history", ["ledger", "documents"]),
  screen("recurring", "Recurring transactions", ["recurring", "documents"], { keywords: "recurring templates schedule repeat monthly" }),
  screen("journal", "Journal entries", ["documents", "ledger", "allocations"], { keywords: "jv journal voucher transfer" }),

  // Expenses & Bills
  screen("expenses", "Expense transactions", ["documents", "ledger", "allocations"], { keywords: "expenses bills payments" }),
  screen("suppliers", "Suppliers", ["documents", "ledger", "allocations"], { keywords: "vendors" }),
  screen("suppliers/:id", "Supplier", ["documents", "ledger", "allocations"]),
  screen("purchases", "Purchase cycle", ["documents", "ledger", "allocations"]),
  screen("quotations", "Supplier quotations", ["documents", "ledger", "allocations"]),
  screen("bills", "Bills", ["documents", "ledger", "allocations"], { keywords: "purchase invoices" }),
  screen("billpayments", "Bill payments", ["documents", "ledger", "allocations"], { keywords: "pay bills" }),

  // Inventory (existing documents)
  screen("inventory", "Inventory", ["items", "documents", "stockAdjustments"], { keywords: "stock quantities on hand" }),
  screen("purchaseorders", "Purchase orders", ["documents", "ledger", "allocations"], { keywords: "po" }),
  screen("itemreceipts", "Item receipts", ["documents", "ledger", "allocations"], { keywords: "grn goods received" }),

  // Sales
  screen("salesoverview", "Sales overview", ["documents", "ledger", "allocations"], { keywords: "sales get paid overview" }),
  screen("sales", "Sales transactions", ["documents", "ledger", "allocations"]),
  screen("productsandservices", "Products & services", ["items"], { keywords: "items catalog SKU stock services" }),
  screen("invoices", "Invoices", ["documents", "ledger", "allocations"]),
  screen("salesorders", "Sales orders", ["documents", "ledger", "allocations"]),
  screen("deliveries", "Deliveries", ["documents", "ledger", "allocations"], { keywords: "service completion" }),
  screen("receipts", "Payments received", ["documents", "ledger", "allocations"], { keywords: "customer receipts receive payment" }),
  screen("creditnotes", "Credit notes", ["documents", "ledger", "allocations"], { keywords: "customer credits" }),

  // Customer Hub
  screen("customer-hub", "Customer Hub overview", ["documents", "ledger", "allocations", "opportunities", "customerAgreements"]),
  screen("customers", "Customers", ["documents", "ledger", "allocations"], { keywords: "clients" }),
  screen("leads", "Leads", ["leads"], { keywords: "prospects customers CRM" }),
  screen("opportunities", "Opportunities", ["leads", "opportunities"], { keywords: "sales CRM pipeline" }),
  screen("proposals", "Proposals", ["customerAgreements"], { keywords: "customer proposal quotes CRM" }),
  screen("proposals/new", "New proposal", ["customerAgreements"]),
  screen("appointments", "Appointments", ["leads", "appointments"], { keywords: "meeting schedule calendar CRM" }),
  screen("contracts", "Contracts", ["customerAgreements"], { keywords: "customer agreement CRM contract" }),
  screen("customers/:id", "Customer", ["documents", "ledger", "allocations"]),
  screen("estimates", "Estimates", ["documents", "ledger", "allocations"], { keywords: "sales quotations" }),

  // Reports
  screen("reports", "Standard reports", [], { keywords: "trial balance profit loss balance sheet ledger aging" }),
  screen("reports/:slug", "Report", ["ledger", "documents", "allocations", "customReports"]),
  screen("customreports", "Custom reports", ["customReports"], { keywords: "saved reports custom filters columns" }),
  screen("managementreports", "Management reports", [], { keywords: "management pack board pdf" }),
  screen("kpis", "KPIs", ["ledger", "documents", "allocations"], { keywords: "kpi metrics margin runway burn debtor days" }),
  screen("agent", "Agent", [], { keywords: "ai assistant chat ask question" }),
  screen("agent/runs", "Runs & usage", [], { keywords: "ai spend budget forecast cost" }),
  screen("agent/incidents", "Agent incidents", [], { keywords: "ai moderation guardrails review" }),
  screen("mileage", "Mileage", ["mileage"], { keywords: "trips travel distance kilometres" }),
  screen("employees", "Employees", ["employees"], { keywords: "team directory" }),
  screen("time", "Time activities", ["employees", "timeActivities"], { keywords: "weekly timesheet time report" }),
  screen("projects", "Projects", ["projects", "ledger"], { keywords: "game project profitability" }),
  screen("agent/settings", "Agent settings", [], { keywords: "configure ai model budget" }),
  screen("cashflow", "Cash flow", ["ledger", "documents", "allocations", "recurring", "cashPlan"], { keywords: "cash flow planner forecast overview runway" }),
  screen("dashboards", "Dashboards", ["ledger", "documents", "allocations", "items"], { keywords: "dashboard charts overview" }),
  screen("budgets", "Budgets", ["budgets", "ledger", "documents"], { keywords: "financial planning" }),

  // Settings
  screen("settings", "Account and settings", [], { keywords: "company settings" }),
  screen("settings/company", "Company settings", [], { keywords: "login activity" }),
  screen("settings/accounting", "Accounting settings", ["periods"], { keywords: "approvals reporting basis periods close" }),
  screen("settings/currencies", "Currencies", [], { keywords: "exchange rates usd aed" }),
  screen("settings/apps", "Apps", [], { keywords: "turn off hide apps pages modules features" }),
  screen("users", "People", [], { keywords: "users manage invite roles ceo admin member accountant" }),
  screen("users/add", "Add a person", [], { keywords: "invite user add access" }),
  screen("users/roles", "Roles & access", [], { keywords: "permissions company access ceo admin member" }),
  screen("users/requests", "Sign-in requests", [], { keywords: "refused sign in attempts access requests" }),
  screen("users/activity", "Sign-in activity", [], { keywords: "login activity last sign in device" }),
  screen("settings/users", "People", [], { keywords: "" }),
  screen("settings/tools", "Tools", ["deletedDocuments"], { keywords: "export backup demo data deleted entries reset" }),
  screen("settings/audit-log", "Audit log", ["audit", "documents"], { keywords: "audit trail history change activity" }),
  screen("settings/connector", "Connector settings", [], { keywords: "mcp claude connector permissions tokens revoke ceo" }),
  screen("settings/connector-log", "Connector audit log", [], { keywords: "mcp claude connector calls tools audit ceo" }),
];

/** "/app/bills" → its route and :params (undefined when unknown). Exact paths win over patterns. */
export function matchRoute(pathname: string): { route: AppRoute; params: Record<string, string> } | undefined {
  const rest = pathname.replace(/^\/app\/?/, "").replace(/\/+$/, "");
  const exact = ROUTES.find((r) => r.path === rest);
  if (exact) return { route: exact, params: {} };
  const parts = rest.split("/");
  for (const r of ROUTES) {
    const pat = r.path.split("/");
    if (pat.length !== parts.length || !r.path.includes(":")) continue;
    const params: Record<string, string> = {};
    if (pat.every((p, i) => (p.startsWith(":") ? ((params[p.slice(1)] = decodeURIComponent(parts[i])), true) : p === parts[i]))) return { route: r, params };
  }
  return undefined;
}
export const routeForPath = (pathname: string) => matchRoute(pathname)?.route;

/** Old hash-routing pages (#/Purchase) and where they live now; old bookmarks and notification links use them. */
const LEGACY_HASH: Record<string, string> = {
  Dashboard: "/app/homepage",
  Sales: "/app/sales",
  Customers: "/app/customers",
  Purchase: "/app/purchases",
  Expenses: "/app/expenses",
  Suppliers: "/app/suppliers",
  Banking: "/app/banking",
  Accounting: "/app/journal",
  "Chart of accounts": "/app/chartofaccounts",
  Reports: "/app/reports",
  Budgets: "/app/budgets",
  Users: "/app/users",
  Administration: "/app/settings",
};

/** "#/Purchase" → "/app/purchases"; undefined when the hash is not an old page. */
export function pathForLegacyHash(hash: string): string | undefined {
  return LEGACY_HASH[decodeURIComponent(hash.replace(/^#\/?/, ""))];
}
