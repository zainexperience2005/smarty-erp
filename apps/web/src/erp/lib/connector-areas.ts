/**
 * Connector (MCP) permissions: what each user may do through /api/mcp, per company and per area.
 * Pure: shared by the server (enforcement) and the CEO's Connector settings screen.
 */

export const CONNECTOR_OPS = ["read", "create", "update", "delete"] as const;
export type ConnectorOp = (typeof CONNECTOR_OPS)[number];

export const CONNECTOR_AREAS = [
  { id: "sales", label: "Sales & customers", hint: "Invoices, estimates, sales orders, deliveries, payments received, credit notes, sales receipts, leads, opportunities, proposals, contracts, appointments" },
  { id: "purchases", label: "Expenses & purchases", hint: "Expenses, bills, bill payments, purchase orders, item receipts, supplier quotations and credits, cheques, credit card credits" },
  { id: "banking", label: "Banking", hint: "Transfers, bank deposits, credit card payments, bank lines, bank rules, matching, reconciliation" },
  { id: "accounting", label: "Accounting", hint: "Journal entries, chart of accounts and balances, periods, exchange rates, reclassify, budgets, recurring templates" },
  { id: "contacts", label: "Customers & suppliers", hint: "Contact records and their balances" },
  { id: "products", label: "Products, projects & team", hint: "Products and services, stock adjustments, projects, employees, time activities, mileage" },
  { id: "reports", label: "Reports", hint: "Standard reports, custom reports, cash plan" },
  { id: "company", label: "Company settings & files", hint: "Company profile, invoice style, apps, reporting basis, attachments" },
] as const;
export type ConnectorArea = (typeof CONNECTOR_AREAS)[number]["id"];
export const AREA_IDS = CONNECTOR_AREAS.map((a) => a.id) as ConnectorArea[];
export const areaLabel = (id: string) => CONNECTOR_AREAS.find((a) => a.id === id)?.label ?? id;

export type ConnectorPerms = Record<ConnectorArea, ConnectorOp[]>;

export const fullPerms = (): ConnectorPerms => Object.fromEntries(AREA_IDS.map((a) => [a, [...CONNECTOR_OPS]])) as ConnectorPerms;
export const readOnlyPerms = (): ConnectorPerms => Object.fromEntries(AREA_IDS.map((a) => [a, ["read"]])) as ConnectorPerms;
export const noPerms = (): ConnectorPerms => Object.fromEntries(AREA_IDS.map((a) => [a, [] as ConnectorOp[]])) as ConnectorPerms;

/** Cleans stored or submitted permissions: known areas and ops only; a missing area has none. */
export function normalizePerms(v: unknown): ConnectorPerms {
  const out = noPerms();
  if (!v || typeof v !== "object") return out;
  for (const a of AREA_IDS) {
    const ops = (v as Record<string, unknown>)[a];
    if (Array.isArray(ops)) out[a] = CONNECTOR_OPS.filter((o) => ops.includes(o));
  }
  return out;
}

export const allows = (perms: ConnectorPerms, area: ConnectorArea, op: ConnectorOp) => perms[area]?.includes(op) ?? false;

/** Engine document type → area. */
const DOC_AREA: Record<string, ConnectorArea> = {
  "Sales receipt": "sales",
  "Refund receipt": "sales",
  "Delayed charge": "sales",
  "Delayed credit": "sales",
  "Sales quotation": "sales",
  "Sales order": "sales",
  Delivery: "sales",
  Invoice: "sales",
  Receipt: "sales",
  "Customer credit": "sales",
  Cheque: "purchases",
  "Credit card credit": "purchases",
  Expense: "purchases",
  "Supplier credit": "purchases",
  "Supplier quotation": "purchases",
  Order: "purchases",
  Acceptance: "purchases",
  Bill: "purchases",
  Payment: "purchases",
  "Pay down credit card": "banking",
  "Bank deposit": "banking",
  Transfer: "banking",
  Journal: "accounting",
};
/** Labels the forms use, so `type: "Purchase order"` maps like `type: "Order"`. */
const LABEL_TYPE: Record<string, string> = {
  "journal entry": "Journal",
  "purchase order": "Order",
  "item receipt": "Acceptance",
  "bill payment": "Payment",
  estimate: "Sales quotation",
  "payment received": "Receipt",
  "receive payment": "Receipt",
  "credit note": "Customer credit",
};
export function docArea(type: unknown): ConnectorArea {
  const t = String(type ?? "").trim();
  const engine = LABEL_TYPE[t.toLowerCase()] ?? Object.keys(DOC_AREA).find((k) => k.toLowerCase() === t.toLowerCase()) ?? t;
  return DOC_AREA[engine] ?? "accounting";
}

/** Engine actions that do not work on a document → area. Document actions are resolved by type. */
export const ACTION_AREA: Record<string, ConnectorArea> = {
  reclassify: "accounting",
  account: "accounting",
  budget: "accounting",
  period: "accounting",
  exchangeRate: "accounting",
  saveRecurring: "accounting",
  deleteRecurring: "accounting",
  useRecurring: "accounting",
  runRecurring: "accounting",
  party: "contacts",
  updateParty: "contacts",
  deleteParty: "contacts",
  restoreParty: "contacts",
  saveItem: "products",
  recordStockAdjustment: "products",
  createEmployee: "products",
  createProject: "products",
  recordTimeActivity: "products",
  saveMileageTrip: "products",
  saveLead: "sales",
  convertLead: "sales",
  saveOpportunity: "sales",
  saveAppointment: "sales",
  finishAppointment: "sales",
  saveCustomerAgreement: "sales",
  transitionCustomerAgreement: "sales",
  contractFromProposal: "sales",
  statement: "banking",
  saveBankRule: "banking",
  deleteBankRule: "banking",
  runBankRules: "banking",
  bankCategorize: "banking",
  match: "banking",
  reconcileStart: "banking",
  reconcileSave: "banking",
  reconcileFinish: "banking",
  reconcileDiscard: "banking",
  reconcileUndo: "banking",
  saveCustomReport: "reports",
  deleteCustomReport: "reports",
  saveCashPlanItem: "reports",
  deleteCashPlanItem: "reports",
  linkAttachment: "company",
  unlinkAttachment: "company",
  deleteAttachment: "company",
  companyProfile: "company",
  appVisibility: "company",
  invoiceStyle: "company",
  settings: "company",
};
/** Actions whose area comes from the document they touch (type in params, or looked up by id). */
export const DOCUMENT_ACTIONS = ["create", "edit", "transition", "deleteDocument", "restoreDocument"];

/** read_records dataset → area ("documents" and "deletedDocuments" are filtered per row instead). */
export const DATASET_AREA: Record<string, ConnectorArea> = {
  core: "accounting",
  ledger: "accounting",
  budgets: "accounting",
  recurring: "accounting",
  leads: "sales",
  opportunities: "sales",
  customerAgreements: "sales",
  appointments: "sales",
  customReports: "reports",
  cashPlan: "reports",
  projects: "products",
  employees: "products",
  timeActivities: "products",
  mileage: "products",
  stockAdjustments: "products",
  items: "products",
  attachments: "company",
  bankRules: "banking",
  reconciliations: "banking",
  statements: "banking",
};

/** Read tools → area (search_transactions / get_transaction filter documents per area instead). */
export const READ_TOOL_AREA: Record<string, ConnectorArea> = {
  run_report: "reports",
  account_balances: "accounting",
  contacts: "contacts",
};

/** "Sales: read, create · Banking: read" — for summaries and the model. */
export function describePerms(p: ConnectorPerms): string {
  const parts = CONNECTOR_AREAS.filter((a) => p[a.id].length).map((a) => `${a.label}: ${p[a.id].join(", ")}`);
  return parts.length ? parts.join(" · ") : "nothing";
}

export type ConnectorRule = { userId: string; companyId: string; perms: ConnectorPerms };
export const ANY_TARGET = "*";
export type RuleSource = "user-company" | "user" | "company" | "default" | "built-in";

/** Most specific stored rule wins: (user, company) → (user, all) → (everyone, company) → (everyone, all) → full access. */
export function resolveRule<R extends ConnectorRule>(rows: R[], userId: string, companyId: string): { perms: ConnectorPerms; source: RuleSource; rule: R | null } {
  const order: [string, string, RuleSource][] = [
    [userId, companyId, "user-company"],
    [userId, ANY_TARGET, "user"],
    [ANY_TARGET, companyId, "company"],
    [ANY_TARGET, ANY_TARGET, "default"],
  ];
  for (const [u, c, source] of order) {
    const r = rows.find((x) => x.userId === u && x.companyId === c);
    if (r) return { perms: r.perms, source, rule: r };
  }
  return { perms: fullPerms(), source: "built-in", rule: null };
}
