/**
 * Smarty ERP — accounting engine.
 *
 * A faithful TypeScript port of the original worker/index.js business rules, running on
 * Postgres. Every action runs inside one SERIALIZABLE transaction, so a request either
 * applies completely or not at all.
 */
import { transaction, getPool, tenantStore, type Queryable, type Row } from "../db";
import { applyAgentSettingsAction } from "../agent/settings";
import { convert, fail, minor, posting, ValidationError, type DocData, type JournalLine } from "./money";

import { dueDateForTerm, hasCustomerMessage, hasPaymentTerms, isPaymentTerm, type PaymentTerm } from "../../erp/lib/document-details";
import { LINE_DOCUMENT_TYPES, MAX_DOCUMENT_AMOUNT, MAX_DOCUMENT_LINES, lineAccountType, lineAmount, type DocumentLine } from "../../erp/lib/document-lines";

import { ADDITIONAL_FORMS, ADDITIONAL_POSTABLE, isAdditionalAccount, isCreditCard } from "../../erp/lib/additional-transactions";

import { INVOICE_LOGO_LIMIT, type InvoiceStyle } from "../../erp/lib/invoice-style";
import { checkProfile, type CompanyProfile } from "../../erp/lib/company-profile";
import { findRule, type BankRule } from "../../erp/lib/bank-rules";
import { cleanSettings } from "../../erp/lib/custom-reports";
import { reportBySlug } from "../../erp/reports/reports";
import { reconcilable, summary } from "../../erp/lib/reconcile";
import { MAX_CATCH_UP, RECURRING_TYPES, nextAfter, pkToday, type RecurringTemplate } from "../../erp/lib/recurring";
import { ATTACHMENT_TYPES, MAX_ATTACHMENTS_PER_DOCUMENT, MAX_ATTACHMENT_BYTES, safeName, type Attachment } from "../../erp/lib/attachments";
import { MAX_RECLASSIFY_LINES, RECLASSIFY_DESTINATION, RECLASSIFY_OFFSET, reclassifiableAccount } from "../../erp/lib/reclassify";
import type { LedgerLine } from "../../erp/lib/types";
import { LEAD_STATUSES, OPPORTUNITY_STAGES, type Lead } from "../../erp/lib/customer-hub";
import { AGREEMENT_TRANSITIONS, type Agreement } from "../../erp/lib/customer-agreements";
import type { Appointment } from "../../erp/lib/appointments";

export { ValidationError } from "./money";

export type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Company = {
  invoiceStyle?: InvoiceStyle;
  /** The original owner (claimed the installation). Always an owner. */
  owner: string;
  /** Additional users with the Owner role (Users tab). */
  owners?: string[];
  /**
   * Approval workflow (Draft → Submit → owner Approve → Post). Off by default: a single person
   * runs the ERP, so saving a transaction approves it and posts it to the ledger straight away.
   */
  approvals?: boolean;
  basis: "Accrual" | "Cash";
  name: string;
  currency: string;
  override: boolean;
  testMode: boolean;
  profile?: CompanyProfile;
  rates?: { currency: string; date: string; rate: string }[];
  demoActive?: boolean;
  demoArchive?: string;
  demoCleanedAt?: string;
  purchaseJVArchive?: string;
  purchaseJVResetAt?: string;
  /** Settings › Apps (UI only): app ids and sidebar page paths hidden from everyone. */
  hiddenApps?: string[];
  hiddenPages?: string[];
};
/** Owner role: the original owner or anyone granted Owner in the Users tab. */
export const isOwner = (config: Company, user: string) => {
  // Smarty ERP roles: in a request, the signed-in user's company role decides (CEO, Chartered
  // Accountant and Admin have owner rights; Member does not).
  const ctx = tenantStore();
  if (ctx?.userId === user && ctx.role) return ctx.role !== "member";
  return config.owner === user || (config.owners ?? []).includes(user);
};

type Doc = {
  id: string;
  number: string;
  type: string;
  date: string;
  status: string;
  party: string | null;
  currency: string;
  amount: number;
  base: number;
  data: DocData;
  creator: string;
  invoice_key: string | null;
  version: number;
  created: string;
};

const DEFAULT_ACCOUNTS: [string, string, string, string | null][] = [
  ["1000", "PKR bank", "Bank", "PKR"],
  ["1010", "USD bank", "Bank", "USD"],
  ["1020", "AED bank", "Bank", "AED"],
  ["1100", "Customer receivables", "Asset", null],
  ["2000", "Supplier payables", "Liability", null],
  ["3000", "Owner capital", "Equity", null],
  ["4000", "Game revenue", "Revenue", null],
  ["5000", "Operating expenses", "Expense", null],
  ["5100", "Platform fees", "Expense", null],
  ["5200", "Exchange differences", "Expense", null],
];
const FINANCIAL = ["Bill", "Invoice", "Expense", "Journal", "Payment", "Receipt", "Transfer", "Supplier credit", "Customer credit"];
const WORKFLOW_TYPES = ["RFQ", "Supplier quotation", "Sales quotation", "Sales order", "Delivery"];
/** Types that write ledger lines when posted; the rest (quotations, orders, GRN, delivery…) end at Approved. */
const POSTING_TYPES = [...FINANCIAL, ...ADDITIONAL_POSTABLE];
const ALL_TYPES = [...POSTING_TYPES, "Delayed charge", "Delayed credit", "Request", "RFQ", "Supplier quotation", "Sales quotation", "Sales order", "Delivery", "Order", "Acceptance"];

const DOCUMENT_PREFIX: Record<string, string> = {
  Request: "REQ",
  RFQ: "RFQ",
  "Supplier quotation": "SQT",
  Order: "PO",
  Acceptance: "GRN",
  Bill: "BILL",
  Payment: "PMT",
  "Supplier credit": "SC",
  "Sales quotation": "EST",
  "Sales order": "SO",
  Delivery: "DEL",
  Invoice: "INV",
  Receipt: "REC",
  "Customer credit": "CN",
  Expense: "EXP",
  Journal: "JV",
  Transfer: "TRF",
  "Sales receipt": "SR",
  "Refund receipt": "RR",
  "Delayed charge": "DC",
  "Delayed credit": "DCR",
  Cheque: "CHQ",
  "Credit card credit": "CCC",
  "Pay down credit card": "CCP",
  "Bank deposit": "DEP",
};

export const uid = () => crypto.randomUUID();
const text = (v: unknown) => String(v ?? "").trim();
const truthy = (v: unknown) => v === true || v === "true";
const date = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) fail("Valid date required");
  return v as string;
};
/** A balance that may be negative (e.g. an overdrawn bank statement), in minor units. */
const signedMinor = (v: unknown, message: string) => {
  const raw = text(v);
  if (!raw) fail(message);
  const negative = raw.startsWith("-");
  return (negative ? -1 : 1) * minor(negative ? raw.slice(1) : raw) || 0;
};

/** Small query helpers bound to a transaction (or the pool for read-only work). */
function helpers(tx: Queryable) {
  const all = async <T = Row>(sql: string, ...params: unknown[]) => (await tx.query<T>(sql, params)).rows;
  const one = async <T = Row>(sql: string, ...params: unknown[]) => (await tx.query<T>(sql, params)).rows[0] as T | undefined;
  const run = async (sql: string, ...params: unknown[]) => (await tx.query(sql, params)).rowCount ?? 0;
  return { all, one, run };
}
type H = ReturnType<typeof helpers>;

async function audit(h: H, actor: string, action: string, record: string | null, detail = "") {
  await h.run("INSERT INTO audit(id,actor,action,record,detail) VALUES($1,$2,$3,$4,$5)", uid(), actor, action, record, detail);
}

export async function loadCompany(h: H): Promise<Company | undefined> {
  return (await h.one<{ data: Company }>("SELECT data FROM settings WHERE id='company'"))?.data;
}
async function saveCompany(h: H, config: Company) {
  await h.run("UPDATE settings SET data=$1 WHERE id='company'", JSON.stringify(config));
}

/**
 * First-run bootstrap: the first signed-in user claims the installation as owner and the
 * default chart of accounts is created. Returns the company config.
 */
export async function bootstrap(h: H, user: string, name?: string): Promise<Company> {
  await h.run(
    "INSERT INTO settings(id,data) VALUES('company',$1) ON CONFLICT (id) DO NOTHING",
    JSON.stringify({ owner: user, basis: "Accrual", name: name ?? tenantStore()?.companyName ?? "Smarty Company", currency: "PKR", override: true, testMode: true }),
  );
  const values = DEFAULT_ACCOUNTS.map((_, i) => `($${i * 4 + 1},$${i * 4 + 2},$${i * 4 + 3},$${i * 4 + 4})`).join(",");
  await h.run(`INSERT INTO accounts(id,name,type,currency) VALUES ${values} ON CONFLICT (id) DO NOTHING`, ...DEFAULT_ACCOUNTS.flat());
  return (await loadCompany(h))!;
}

/** Sets up a new company's books (settings row and default chart of accounts) in the current schema. */
export async function initCompany(user: string, name: string): Promise<Company> {
  return transaction((tx) => bootstrap(helpers(tx), user, name));
}

/** Throws 403 unless `user` owns this installation. */
export async function requireOwner(user: string): Promise<Company> {
  const h = helpers(getPool());
  let config = await loadCompany(h);
  if (!config) config = await transaction((tx) => bootstrap(helpers(tx), user));
  if (!isOwner(config, user)) fail("Owner access required", 403);
  return config;
}

/**
 * Hands the installation to another user (run by `npm run db:setup` when OWNER_EMAIL changes).
 * Past approvals keep the previous owner's id; the change is recorded in the audit trail.
 */
export async function transferOwnership(newOwner: string, note: string): Promise<{ from: string; to: string } | null> {
  return transaction(async (tx) => {
    const h = helpers(tx);
    const config = await loadCompany(h);
    if (!config || config.owner === newOwner) return null;
    await saveCompany(h, { ...config, owner: newOwner });
    await audit(h, newOwner, "Transferred ownership", "company", note);
    return { from: config.owner, to: newOwner };
  });
}

/** Grants or removes the Owner role (Users tab). The original owner always stays an owner. */
export async function setRole(actor: string, target: string, role: "owner" | "member", label: string, opts: { viaInvite?: boolean } = {}): Promise<void> {
  await transaction(async (tx) => {
    const h = helpers(tx);
    const config = await loadCompany(h);
    if (!config) return fail("The ERP has not been set up yet", 503);
    // An accepted invitation applies the role its (owner) sender chose when it was issued.
    if (!opts.viaInvite && !isOwner(config, actor)) fail("Owner access required", 403);
    const owners = new Set(config.owners ?? []);
    if (role === "owner") {
      if (isOwner(config, target)) return;
      owners.add(target);
    } else {
      if (target === config.owner) fail("The original owner (OWNER_EMAIL) always keeps the Owner role", 400);
      if (!owners.has(target)) return;
      owners.delete(target);
    }
    await saveCompany(h, { ...config, owners: [...owners] });
    await audit(h, actor, role === "owner" ? "Granted Owner role" : "Set Member role", "users", label + (opts.viaInvite ? " (accepted invitation)" : ""));
  });
}

/** Drops a removed user from the Owner role list (their records and audit history stay). */
export async function forgetUser(actor: string, target: string, label: string): Promise<void> {
  await transaction(async (tx) => {
    const h = helpers(tx);
    const config = await loadCompany(h);
    if (!config) return;
    if (target === config.owner) fail("The original owner cannot be removed", 400);
    if ((config.owners ?? []).includes(target)) await saveCompany(h, { ...config, owners: (config.owners ?? []).filter((o) => o !== target) });
    await audit(h, actor, "Removed user access", "users", label);
  });
}

/** Audit entry for user-management events that do not change ERP data (invites etc.). */
export async function auditUsers(actor: string, action: string, detail: string): Promise<void> {
  await transaction((tx) => audit(helpers(tx), actor, action, "users", detail));
}

/**
 * Any signed-in company user (the API layer already checked the user was added).
 * Owner-only steps (approve, delete, restore, period/admin tools) keep their own checks below.
 * The installation must already be claimed by the owner (`npm run db:setup`).
 */
export async function requireMember(): Promise<Company> {
  const config = await loadCompany(helpers(getPool()));
  if (!config) return fail("The ERP has not been set up yet. Ask the owner to run the setup first.", 503);
  return config;
}

// ---------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------

export const RESOURCES = [
  "core",
  "items",
  "documents",
  "deletedDocuments",
  "ledger",
  "allocations",
  "budgets",
  "statements",
  "matches",
  "bankCategories",
  "bankRules",
  "reconciliations",
  "recurring",
  "attachments",
  "leads",
  "opportunities",
  "customerAgreements",
  "appointments",
  "customReports",
  "cashPlan",
  "projects",
  "employees",
  "timeActivities",
  "mileage",
  "stockAdjustments",
  "periods",
  "audit",
] as const;
export type Resource = (typeof RESOURCES)[number];

const DOCUMENTS_WITH_LINES = `SELECT d.*, COALESCE(
  (SELECT jsonb_agg(to_jsonb(l) - 'document' ORDER BY l.position) FROM document_lines l WHERE l.document=d.id),
  '[]'::jsonb
) AS document_lines FROM documents d`;

const RESOURCE_SQL: Record<Exclude<Resource, "core">, string> = {
  items: "SELECT * FROM items ORDER BY lower(name), id",
  documents: `${DOCUMENTS_WITH_LINES} WHERE status<>'Deleted' ORDER BY created DESC, number DESC`,
  deletedDocuments: `${DOCUMENTS_WITH_LINES} WHERE status='Deleted' ORDER BY created DESC, number DESC`,
  ledger: "SELECT * FROM ledger ORDER BY date, id",
  allocations: "SELECT * FROM allocations",
  budgets: "SELECT * FROM budgets ORDER BY month DESC, account",
  statements: "SELECT * FROM statements ORDER BY date DESC, reference",
  matches: "SELECT * FROM matches",
  bankCategories: "SELECT * FROM bank_categories",
  bankRules: "SELECT * FROM bank_rules ORDER BY priority, created, id",
  reconciliations: `SELECT r.*, COALESCE((SELECT jsonb_agg(l.ledger ORDER BY l.ledger) FROM reconciliation_lines l WHERE l.reconciliation=r.id), '[]'::jsonb) AS cleared
    FROM reconciliations r ORDER BY r.account, r.statement_date DESC, r.created DESC`,
  recurring: "SELECT * FROM recurring_templates ORDER BY lower(name), id",
  attachments: "SELECT * FROM attachments ORDER BY created DESC, id",
  // $1 = the reading user: their own custom reports plus those shared with the team.
  customReports: "SELECT * FROM custom_reports WHERE shared OR owner=$1 ORDER BY lower(name), id",
  employees: "SELECT id,name,email FROM employees ORDER BY lower(name),id",
  stockAdjustments: "SELECT * FROM stock_adjustments ORDER BY date DESC,id",
  mileage: "SELECT * FROM mileage_trips WHERE category='business' OR creator=$1 OR $2 ORDER BY date DESC,id",
  timeActivities: "SELECT * FROM time_activities ORDER BY date DESC,id",
  projects: "SELECT name FROM projects ORDER BY lower(name), name",
  cashPlan: "SELECT * FROM cash_plan_items ORDER BY date, created, id",
  leads: "SELECT * FROM leads ORDER BY lower(name), id",
  opportunities: "SELECT * FROM opportunities ORDER BY close_date, lower(title), id",
  customerAgreements: "SELECT * FROM customer_agreements ORDER BY created DESC, id",
  appointments: "SELECT * FROM appointments ORDER BY date, start_time, id",
  periods: "SELECT * FROM periods ORDER BY month DESC",
  audit: "SELECT * FROM audit ORDER BY created DESC LIMIT 500",
};

export async function readResource(resource: Resource, user: { id: string; name: string; email: string }) {
  const config = await requireMember();
  const h = helpers(getPool());
  if (resource === "core") {
    const [accounts, parties] = await Promise.all([
      h.all("SELECT * FROM accounts ORDER BY id"),
      h.all("SELECT * FROM parties ORDER BY name"),
    ]);
    return {
      currentUser: { id: user.id, name: user.name, email: user.email, isOwner: isOwner(config, user.id), role: tenantStore()?.userId === user.id ? tenantStore()?.role : undefined },
      config,
      accounts,
      parties,
    };
  }
  if (resource === "mileage") return h.all(RESOURCE_SQL.mileage, user.id, isOwner(config, user.id));
  return h.all(RESOURCE_SQL[resource], ...(resource === "customReports" ? [user.id] : []));
}

// ---------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------

type AgentAudit = { id: string; actorName: string; tool: string; reason?: string };

/** Entry point for every POST action. Database rule violations become friendly 400 errors. */
export async function runAction(user: string, b: Body, agent?: AgentAudit): Promise<Body> {
  try {
    const result = await dispatch(user, b, agent);
    if (b.action === "deleteAttachment") {
      try {
        const { deleteObject } = await import("../storage");
        await deleteObject(result.storageKey);
      } catch (error) {
        console.error("[attachments] stored file not deleted", error instanceof Error ? error.name : "Unknown error");
        return { ok: true, storageCleanupPending: true };
      }
      return { ok: true };
    }
    return result;
  } catch (error) {
    const e = error as { code?: string; message?: string };
    if (e?.code === "23505") throw new ValidationError("Duplicate record or already processed action");
    if (e?.code === "23514" || e?.code === "P0001") throw new ValidationError(e.message ?? "Rule violation");
    if (e?.code === "23503") throw new ValidationError("This record is linked to other entries");
    throw error;
  }
}

async function dispatch(user: string, b: Body, agent?: AgentAudit): Promise<Body> {
  if (typeof b !== "object" || b === null || typeof b.action !== "string") fail("Unknown action");
  // Membership check first; owner-only actions are checked individually below.
  await requireMember();
  if (["purchaseJVResetPreview", "purchaseJVReset", "purchaseJVRestore"].includes(b.action))
    return resetPurchaseJV(user, b.action === "purchaseJVRestore" ? "restore" : b.action === "purchaseJVResetPreview" ? "preview" : "remove");
  if (["demoCleanupPreview", "demoCleanup", "demoRestore"].includes(b.action))
    return demoCleanup(user, b.action === "demoRestore" ? "restore" : b.action === "demoCleanupPreview" ? "preview" : "remove");
  if (b.action === "demoStep") {
    const config = await requireOwner(user);
    if (!config.testMode) fail("Demo data is available only in testing mode");
    return seedDemo(user, Number(b.group), b.date);
  }
  return transaction(async (tx) => {
    if (!agent) return applyAction(tx, user, b);
    // Claim the approved call in the same transaction as its write. A rollback
    // releases the claim, and a duplicate cannot apply the ledger change again.
    const claim = await tx.query(
      "INSERT INTO audit(id,actor,action,detail) VALUES($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING",
      [agent.id, user, `Smarty AI for ${agent.actorName}`, agent.reason ? `${agent.tool}: ${agent.reason}` : agent.tool],
    );
    if (!claim.rowCount) fail("This approved change was already processed");
    const result = await applyAction(tx, user, b);
    const record = result.document ?? result.rule ?? result.item ?? result.party ?? b.statement ?? b.id ?? null;
    if (typeof record === "string") await tx.query("UPDATE audit SET record=$2 WHERE id=$1", [agent.id, record]);
    return result;
  });
}

async function applyAction(tx: Queryable, user: string, b: Body): Promise<Body> {
  const h = helpers(tx);
  const config = await bootstrap(h, user);
  const doc = (id: unknown) => h.one<Doc>("SELECT * FROM documents WHERE id=$1", String(id ?? ""));
  const acct = (id: unknown) => h.one("SELECT * FROM accounts WHERE id=$1", String(id ?? ""));

  switch (b.action) {
    case "saveAppointment": {
      const title = text(b.title);
      const location = text(b.location);
      const notes = text(b.notes);
      if (!title || title.length > 160) fail("Enter an appointment title of up to 160 characters");
      if (location.length > 500 || notes.length > 2000) fail("Keep the location to 500 characters and notes to 2,000 characters");
      const day = date(b.date);
      if (new Date(day).toISOString().slice(0, 10) !== day) fail("Valid date required");
      const start = text(b.start_time);
      const end = text(b.end_time);
      const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      if (!time.test(start) || !time.test(end) || start >= end) fail("Choose an end time after the start time on the same day");
      const lead = text(b.lead) || null;
      const customer = text(b.customer) || null;
      if (Boolean(lead) === Boolean(customer)) fail("Choose a lead or customer");
      const existing = b.id ? await h.one<Appointment>("SELECT * FROM appointments WHERE id=$1 FOR UPDATE", text(b.id)) : undefined;
      if (b.id && existing?.status !== "Scheduled") fail("Only scheduled appointments can be edited");
      if (lead && lead !== existing?.lead && !await h.one("SELECT id FROM leads WHERE id=$1 AND customer IS NULL AND status<>'Lost' FOR SHARE", lead))
        fail("Choose an open lead");
      if (customer && customer !== existing?.customer && !await h.one("SELECT id FROM parties WHERE id=$1 AND type='Customer' AND active FOR SHARE", customer))
        fail("Choose an active customer");
      const id = existing?.id ?? uid();
      if (existing) {
        await h.run("UPDATE appointments SET title=$2,customer=$3,lead=$4,date=$5,start_time=$6,end_time=$7,location=$8,notes=$9 WHERE id=$1",
          id, title, customer, lead, day, start, end, location, notes);
      } else {
        await h.run("INSERT INTO appointments(id,title,customer,lead,date,start_time,end_time,location,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          id, title, customer, lead, day, start, end, location, notes);
      }
      await audit(h, user, existing ? "Updated appointment" : "Scheduled appointment", id, title);
      return { ok: true, appointment: id };
    }
    case "finishAppointment": {
      if (b.status !== "Completed" && b.status !== "Cancelled") fail("Choose completed or cancelled");
      const id = text(b.id);
      const appointment = await h.one<{ title: string }>("UPDATE appointments SET status=$2 WHERE id=$1 AND status='Scheduled' RETURNING title", id, b.status);
      if (!appointment) return fail("Only scheduled appointments can change status", 409);
      await audit(h, user, `${b.status} appointment`, id, appointment.title);
      return { ok: true };
    }
    case "saveCustomerAgreement": {
      const kind = b.kind;
      if (kind !== "Proposal" && kind !== "Contract") fail("Choose a proposal or contract");
      const title = text(b.title);
      const scope = text(b.scope);
      if (!title || title.length > 160) fail("Enter a title of up to 160 characters");
      if (!scope || scope.length > 10000) fail("Enter a scope of up to 10,000 characters");
      const existing = b.id ? await h.one<Agreement>("SELECT * FROM customer_agreements WHERE id=$1 FOR UPDATE", text(b.id)) : undefined;
      if (b.id && (!existing || existing.status !== "Draft" || existing.kind !== kind)) fail("Only drafts of this type can be edited");
      const customer = text(b.customer);
      if (existing?.proposal && customer !== existing.customer) fail("Keep the customer from the linked proposal");
      if (customer !== existing?.customer && !await h.one("SELECT id FROM parties WHERE id=$1 AND type='Customer' AND active FOR SHARE", customer))
        fail("Choose an active customer");
      const start = kind === "Contract" && b.start_date ? date(b.start_date) : null;
      const end = b.end_date ? date(b.end_date) : null;
      if ([start, end].some((value) => value && new Date(value).toISOString().slice(0, 10) !== value)) fail("Valid date required");
      if (start && end && start > end) fail("The end date must be on or after the start date");
      const amount = minor(text(b.amount) || "0");
      const id = existing?.id ?? uid();
      if (existing) {
        await h.run("UPDATE customer_agreements SET customer=$2,title=$3,scope=$4,amount=$5,start_date=$6,end_date=$7 WHERE id=$1", id, customer, title, scope, amount, start, end);
      } else {
        await h.run("INSERT INTO customer_agreements(id,customer,title,scope,amount,start_date,end_date,kind) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", id, customer, title, scope, amount, start, end, kind);
      }
      await audit(h, user, existing ? `Updated ${kind.toLowerCase()}` : `Created ${kind.toLowerCase()}`, id, title);
      return { ok: true, agreement: id };
    }
    case "transitionCustomerAgreement": {
      const id = text(b.id);
      const agreement = await h.one<Agreement>("SELECT * FROM customer_agreements WHERE id=$1 FOR UPDATE", id);
      if (!agreement) return fail("Proposal or contract not found");
      const next = text(b.next);
      if (!AGREEMENT_TRANSITIONS[`${agreement.kind}:${agreement.status}`]?.includes(next)) fail("This status change is no longer available");
      await h.run("UPDATE customer_agreements SET status=$2 WHERE id=$1", id, next);
      await audit(h, user, `${agreement.kind} marked ${next.toLowerCase()}`, id, agreement.title);
      return { ok: true };
    }
    case "contractFromProposal": {
      const proposal = await h.one<Agreement>("SELECT * FROM customer_agreements WHERE id=$1 AND kind='Proposal' AND status='Accepted' FOR UPDATE", text(b.id));
      if (!proposal) return fail("Choose an accepted proposal");
      const id = uid();
      const changed = await h.run(
        "INSERT INTO customer_agreements(id,kind,customer,proposal,title,scope,amount) VALUES($1,'Contract',$2,$3,$4,$5,$6) ON CONFLICT (proposal) DO NOTHING",
        id, proposal.customer, proposal.id, proposal.title, proposal.scope, proposal.amount,
      );
      if (!changed) return { ok: true, agreement: (await h.one<{ id: string }>("SELECT id FROM customer_agreements WHERE proposal=$1", proposal.id))?.id };
      await audit(h, user, "Created contract from proposal", id, proposal.title);
      return { ok: true, agreement: id };
    }
    case "agentSettings":
    case "agentModelSave":
    case "agentIncidentReview":
    case "agentBudgetRaise":
      if (!isOwner(config, user)) fail("Only owners can manage the AI Agent", 403);
      return applyAgentSettingsAction(tx, user, b.action, b);
    case "deleteDocument": {
      if (!isOwner(config, user)) fail("Only the owner can delete entries", 403);
      const d = await doc(b.id);
      if (!d) fail("Entry not found");
      if (d!.status === "Deleted") return { ok: true };
      if (["Posted", "Reversed"].includes(d!.status) || (await h.one("SELECT id FROM ledger WHERE document=$1", d!.id)))
        fail("Posted entries cannot be deleted; use a linked reversal to preserve ledger history");
      if (!["Draft", "Submitted", "Approved", "Cancelled"].includes(d!.status)) fail("This entry cannot be deleted");
      if (
        await h.one(
          "SELECT id FROM documents WHERE id<>$1 AND status NOT IN ('Deleted','Cancelled') AND (data->>'related'=$1 OR data->>'fulfilment'=$1 OR data->>'delayedSource'=$1)",
          d!.id,
        )
      )
        fail("Delete or cancel dependent unposted entries first");
      if (await h.one("SELECT id FROM allocations WHERE source=$1 OR target=$1", d!.id)) fail("Allocated entries cannot be deleted");
      const mapping = await h.one("SELECT * FROM bank_categories WHERE document=$1", d!.id);
      const archive = { document: d, mapping, deletedAt: new Date().toISOString(), deletedBy: user };
      const changed = await h.run("UPDATE documents SET status='Deleted', version=version+1 WHERE id=$1 AND version=$2", d!.id, d!.version);
      if (!changed) fail("Entry changed; refresh before deleting");
      await h.run(
        "INSERT INTO settings(id,data) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
        "deleted-document-" + d!.id,
        JSON.stringify(archive),
      );
      await h.run("DELETE FROM bank_categories WHERE document=$1", d!.id);
      await audit(h, user, "Owner deleted entry (recoverable)", d!.id, d!.number);
      break;
    }
    case "restoreDocument": {
      if (!isOwner(config, user)) fail("Only the owner can restore entries", 403);
      const d = await doc(b.id);
      if (!d || d.status !== "Deleted") fail("Deleted entry not found");
      const saved = await h.one<{ data: { mapping?: { statement: string } | null } }>("SELECT data FROM settings WHERE id=$1", "deleted-document-" + d!.id);
      if (!saved) fail("Recovery record missing");
      const old = saved!.data;
      if (old.mapping) {
        if (
          (await h.one("SELECT statement FROM matches WHERE statement=$1", old.mapping.statement)) ||
          (await h.one("SELECT statement FROM bank_categories WHERE statement=$1", old.mapping.statement))
        )
          fail("Bank row was reused; resolve that category before restoring");
        await h.run("INSERT INTO bank_categories(statement,document) VALUES($1,$2)", old.mapping.statement, d!.id);
      }
      await h.run("UPDATE documents SET status='Draft', version=version+1 WHERE id=$1 AND status='Deleted'", d!.id);
      await audit(h, user, "Owner restored entry as draft", d!.id, d!.number);
      break;
    }
    case "settings": {
      if (b.basis !== undefined) config.basis = b.basis === "Cash" ? "Cash" : "Accrual";
      if (b.approvals !== undefined) {
        if (!isOwner(config, user)) fail("Only an owner can change the approval workflow", 403);
        config.approvals = truthy(b.approvals);
      }
      await saveCompany(h, config);
      await audit(h, user, "Settings changed", "company", JSON.stringify(config));
      break;
    }
    case "appVisibility": {
      if (!isOwner(config, user)) fail("Only an owner can choose which apps are used", 403);
      const list = (v: unknown) => {
        if (!Array.isArray(v) || v.length > 100 || !v.every((x) => typeof x === "string" && /^[a-z0-9-]{1,40}$/.test(x))) fail("Choose apps and pages from the list");
        return [...new Set(v as string[])].sort();
      };
      config.hiddenApps = list(b.hiddenApps);
      config.hiddenPages = list(b.hiddenPages);
      await saveCompany(h, config);
      await audit(h, user, "Apps changed", "company", JSON.stringify({ hiddenApps: config.hiddenApps, hiddenPages: config.hiddenPages }));
      break;
    }
    case "companyProfile": {
      if (!isOwner(config, user)) fail("Only an owner can change the company details", 403);
      const profile = checkProfile(b);
      if (typeof profile === "string") fail(profile);
      config.profile = profile as CompanyProfile;
      await saveCompany(h, config);
      await audit(h, user, "Updated company details", "company", JSON.stringify(profile));
      break;
    }
    case "invoiceStyle": {
      if (!isOwner(config, user)) fail("Only an owner can change invoice styles", 403);
      const accent = text(b.accent);
      if (!/^#[0-9a-f]{6}$/i.test(accent) || typeof b.showLogo !== "boolean") fail("Choose a valid invoice colour and logo preference");
      const logo = text(b.logo);
      if (logo) {
        if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(logo) || logo.length > Math.ceil(INVOICE_LOGO_LIMIT / 3) * 4 + 22)
          fail("Choose a PNG logo up to 128 KB");
        const bytes = Buffer.from(logo.slice(22), "base64");
        if (bytes.length < 24 || bytes.length > INVOICE_LOGO_LIMIT ||
            bytes.subarray(0, 16).toString("hex") !== "89504e470d0a1a0a0000000d49484452" ||
            bytes.readUInt32BE(16) < 1 || bytes.readUInt32BE(16) > 360 || bytes.readUInt32BE(20) < 1 || bytes.readUInt32BE(20) > 120)
          fail("Choose a valid logo image");
      }
      config.invoiceStyle = { accent, showLogo: b.showLogo, ...(logo ? { logo } : {}) };
      await saveCompany(h, config);
      await audit(h, user, "Updated invoice style", "company");
      break;
    }
    case "exchangeRate": {
      if (!["USD", "AED"].includes(b.currency)) fail("Choose USD or AED");
      date(b.date);
      convert(100, b.rate);
      config.rates = (config.rates || []).filter((r) => !(r.currency === b.currency && r.date === b.date));
      config.rates.push({ currency: b.currency, date: b.date, rate: String(b.rate) });
      await saveCompany(h, config);
      await audit(h, user, "Exchange rate set", b.currency, JSON.stringify({ date: b.date, rate: b.rate }));
      break;
    }
    case "deleteParty":
    case "restoreParty": {
      if (!isOwner(config, user)) fail("Only the owner can delete or restore suppliers and customers", 403);
      const p = await h.one("SELECT * FROM parties WHERE id=$1", String(b.id ?? ""));
      if (!p) fail("Supplier or customer not found");
      const active = b.action === "restoreParty";
      await h.run("UPDATE parties SET active=$1 WHERE id=$2", active, p!.id);
      await audit(
        h,
        user,
        p!.type + (active ? " restored" : " deleted from active directory (recoverable)"),
        p!.id,
        JSON.stringify({ name: p!.name, oldActive: p!.active, newActive: active }),
      );
      break;
    }
    case "updateParty": {
      const id = text(b.id);
      const name = text(b.name);
      if (!name) fail("Name required");
      const address = b.address === undefined ? null : text(b.address);
      if (address && address.length > 500) fail("Keep the address to 500 characters");
      const updated = await h.one(
        "UPDATE parties SET name=$2,email=COALESCE($3,email),address=COALESCE($4,address) WHERE id=$1 RETURNING id",
        id, name, b.email === undefined ? null : text(b.email), address,
      );
      if (!updated) fail("Supplier or customer not found", 404);
      await audit(h, user, "Updated party", id, name);
      return { ok: true, party: id };
    }
    case "party": {
      if (!text(b.name)) fail("Name required");
      if (text(b.address).length > 500) fail("Keep the address to 500 characters");
      await h.run(
        "INSERT INTO parties(id,name,type,email,address) VALUES($1,$2,$3,$4,$5)",
        uid(),
        text(b.name),
        b.type === "Customer" ? "Customer" : "Supplier",
        text(b.email),
        text(b.address),
      );
      await audit(h, user, "Created party", text(b.name));
      break;
    }
    case "saveLead": {
      const id = text(b.id) || uid();
      const name = text(b.name);
      const email = text(b.email);
      const notes = text(b.notes);
      if (!name || name.length > 160) fail("Enter a lead name of up to 160 characters");
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) fail("Enter a valid email address");
      if (!LEAD_STATUSES.includes(b.status)) fail("Choose a lead status");
      if (notes.length > 2000) fail("Keep notes to 2,000 characters");
      if (b.id) {
        const changed = await h.run("UPDATE leads SET name=$2,email=$3,notes=$4,status=$5 WHERE id=$1 AND customer IS NULL", id, name, email, notes, b.status);
        if (!changed) fail("Only existing, unconverted leads can be edited");
      } else {
        await h.run("INSERT INTO leads(id,name,email,notes,status) VALUES($1,$2,$3,$4,$5)", id, name, email, notes, b.status);
      }
      await audit(h, user, b.id ? "Updated lead" : "Created lead", id, name);
      return { ok: true, lead: id };
    }
    case "convertLead": {
      const lead = await h.one<Lead>("SELECT * FROM leads WHERE id=$1 FOR UPDATE", text(b.id));
      if (!lead) return fail("Lead not found");
      if (lead.customer) return { ok: true, customer: lead.customer };
      if (lead.status === "Lost") fail("Reopen the lead before converting it");
      const customer = uid();
      await h.run("INSERT INTO parties(id,name,type,email) VALUES($1,$2,'Customer',$3)", customer, lead.name, lead.email);
      await h.run("UPDATE leads SET customer=$2 WHERE id=$1", lead.id, customer);
      await h.run("UPDATE opportunities SET customer=$2,lead=NULL WHERE lead=$1", lead.id, customer);
      await h.run("UPDATE appointments SET customer=$2,lead=NULL WHERE lead=$1", lead.id, customer);
      await audit(h, user, "Converted lead", customer, lead.name);
      return { ok: true, customer };
    }
    case "saveOpportunity": {
      const id = text(b.id) || uid();
      const title = text(b.title);
      const lead = text(b.lead) || null;
      const customer = text(b.customer) || null;
      const notes = text(b.notes);
      const closeDate = b.close_date ? date(b.close_date) : null;
      if (closeDate && new Date(closeDate).toISOString().slice(0, 10) !== closeDate) fail("Valid date required");
      if (!title || title.length > 160) fail("Enter an opportunity name of up to 160 characters");
      if (!OPPORTUNITY_STAGES.includes(b.stage)) fail("Choose a pipeline stage");
      if (notes.length > 2000) fail("Keep notes to 2,000 characters");
      if (Boolean(lead) === Boolean(customer)) fail("Choose a lead or customer");
      const existing = b.id ? await h.one<{ lead: string | null; customer: string | null }>("SELECT lead,customer FROM opportunities WHERE id=$1", id) : undefined;
      if (b.id && !existing) fail("Opportunity not found");
      if (lead && lead !== existing?.lead && !await h.one("SELECT id FROM leads WHERE id=$1 AND customer IS NULL AND status<>'Lost' FOR SHARE", lead))
        fail("Choose an open lead");
      if (customer && customer !== existing?.customer && !await h.one("SELECT id FROM parties WHERE id=$1 AND type='Customer' AND active FOR SHARE", customer))
        fail("Choose an active customer");
      const amount = minor(text(b.amount) || "0");
      if (b.id) {
        await h.run("UPDATE opportunities SET title=$2,lead=$3,customer=$4,stage=$5,amount=$6,close_date=$7,notes=$8 WHERE id=$1", id, title, lead, customer, b.stage, amount, closeDate, notes);
      } else {
        await h.run("INSERT INTO opportunities(id,title,lead,customer,stage,amount,close_date,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", id, title, lead, customer, b.stage, amount, closeDate, notes);
      }
      await audit(h, user, b.id ? "Updated opportunity" : "Created opportunity", id, title);
      return { ok: true, opportunity: id };
    }
    case "saveItem": {
      const name = text(b.name);
      if (!name) fail("Item name required");
      if (!["service", "non-stock", "stock"].includes(b.type)) fail("Invalid item type");
      if (b.active !== undefined && typeof b.active !== "boolean") fail("Invalid item status");
      const salesPrice = minor(b.sales_price ?? "0");
      const purchaseCost = minor(b.purchase_cost ?? "0");
      const id = b.id == null ? null : text(b.id);
      const existing = id === null ? undefined : await h.one("SELECT active FROM items WHERE id=$1", id);
      if (id !== null && !existing) fail("Item not found", 404);

      const income = text(b.income_account) || null;
      const expense = text(b.expense_account) || null;
      if (income) {
        const account = await acct(income);
        if (account?.type !== "Revenue" || !account.active) fail("Choose an active income account");
      }
      if (expense) {
        const account = await acct(expense);
        if (account?.type !== "Expense" || !account.active) fail("Choose an active expense account");
      }

      const itemId = id ?? uid();
      const values = [itemId, name, text(b.sku) || null, b.type, salesPrice, purchaseCost, income, expense, b.active ?? existing?.active ?? true];
      if (existing) {
        await h.run("UPDATE items SET name=$2,sku=$3,type=$4,sales_price=$5,purchase_cost=$6,income_account=$7,expense_account=$8,active=$9 WHERE id=$1", ...values);
      } else {
        await h.run("INSERT INTO items(id,name,sku,type,sales_price,purchase_cost,income_account,expense_account,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", ...values);
      }
      await audit(h, user, existing ? "Updated item" : "Created item", itemId, name);
      return { ok: true, item: itemId };
    }
    case "account": {
      if (!text(b.name) || !/^\d{4,8}$/.test(String(b.id))) fail("Account code and name required");
      if (!["Bank", "Expense", "Revenue", "Asset", "Liability", "Equity"].includes(b.type)) fail("Invalid account type");
      const creditCard = b.creditCard === true;
      if (creditCard && (b.type !== "Liability" || !["PKR", "USD", "AED"].includes(b.currency))) fail("Choose a currency for the credit card liability account");
      await h.run(
        "INSERT INTO accounts(id,name,type,currency,credit_card) VALUES($1,$2,$3,$4,$5)",
        b.id,
        text(b.name),
        b.type,
        ["PKR", "USD", "AED"].includes(b.currency) ? b.currency : null,
        creditCard,
      );
      await audit(h, user, "Created account", b.id);
      break;
    }
    case "create":
    case "edit": {
      const saved = await createOrEdit(h, user, config, b);
      // Files attached before the first save are uploaded unlinked; link them now.
      if (Array.isArray(b.attachments) && b.attachments.length) await linkAttachments(h, user, config, String(saved.document), b.attachments);
      // Demo samples drive their own states; everything else completes on save unless approvals are on.
      if (!config.approvals && !b.demoKey && saved.document) await completeDocument(h, user, config, String(saved.document));
      return saved;
    }
    case "approvePurchase":
      fail(config.approvals ? "Purchase requires Submit, owner Approve, then Post to Ledger" : "Purchases are approved automatically when saved");
      break;
    case "transition":
      await transition(h, user, config, b);
      break;
    case "reclassify":
      if (!isOwner(config, user)) fail("Only an owner can reclassify transactions", 403);
      return reclassify(h, user, b);
    case "budget": {
      if (!/^\d{4}-\d{2}$/.test(String(b.month))) fail("Month required");
      if (!(await acct(b.account))) fail("Select an account");
      await h.run(
        "INSERT INTO budgets(id,month,account,game,amount) VALUES($1,$2,$3,$4,$5)",
        uid(),
        b.month,
        b.account,
        text(b.game),
        minor(b.amount),
      );
      await audit(h, user, "Budget owner override", b.month, text(b.reason));
      break;
    }
    case "period": {
      if (!text(b.reason)) fail("Reason required");
      if (!/^\d{4}-\d{2}$/.test(String(b.month))) fail("Month required");
      const closed = truthy(b.closed);
      await h.run("INSERT INTO periods(month,closed) VALUES($1,$2) ON CONFLICT(month) DO UPDATE SET closed=excluded.closed", b.month, closed);
      await audit(h, user, closed ? "Closed period" : "Reopened period", b.month, text(b.reason));
      break;
    }
    case "demoBankCredits": {
      if (!isOwner(config, user)) fail("Owner access required", 403);
      if (!config.testMode || !config.demoActive) fail("Load demo data in testing mode first");
      const day = date(b.date);
      if (new Date(day).toISOString().slice(0, 10) !== day) fail("Invalid demo date");
      const bank = "DEMO-BANK-CREDITS";
      await h.run("INSERT INTO accounts(id,name,type,currency) VALUES($1,'[DEMO] Bank credits','Bank','PKR') ON CONFLICT (id) DO NOTHING", bank);
      let balance = 0;
      let imported = 0;
      for (const [suffix, amount, description] of [
        ["001", 400000, "IBFT credit\nFictional customer payment"],
        ["002", 470000, "Wallet settlement\nFictional online sales"],
        ["003", 600000, "Bank transfer credit\nFictional publisher payout"],
      ] as const) {
        balance += amount;
        const reference = "DEMO-STMT-CREDIT-" + suffix;
        imported += (await h.run(
          "INSERT INTO statements(id,bank,date,value_date,reference,amount,balance,description) VALUES($1,$2,$3,$3,$1,$4,$5,$6) ON CONFLICT (id) DO NOTHING",
          reference, bank, day, amount, balance, description,
        )) ?? 0;
      }
      if (imported) await audit(h, user, "Loaded demo bank credits", bank, String(imported));
      return { ok: true, imported };
    }
    case "statement": {
      const bank = await h.one("SELECT * FROM accounts WHERE id=$1 AND active", String(b.bank ?? ""));
      if (!bank || bank.type !== "Bank" || bank.currency !== "PKR") fail("Select a PKR bank account");
      if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 500) fail("Import up to 500 rows");
      const rows = (b.rows as Body[]).map((r) => {
        date(r.date);
        if (new Date(r.date).toISOString().slice(0, 10) !== r.date) fail("Invalid statement date");
        if (!text(r.reference)) fail("Reference required");
        const raw = String(r.amount);
        const n = minor(raw.replace(/^-/, "")) * (raw.startsWith("-") ? -1 : 1);
        if (!n) fail("Statement amounts must not be zero");
        const valueDate = text(r.value_date) ? date(r.value_date) : null;
        if (valueDate && new Date(valueDate).toISOString().slice(0, 10) !== valueDate) fail("Invalid statement value date");
        const balance = text(r.balance) ? signedMinor(r.balance, "Enter the statement balance") : null;
        return [uid(), b.bank, r.date, text(r.reference), n, text(r.description), valueDate, balance];
      });
      for (const r of rows)
        await h.run("INSERT INTO statements(id,bank,date,reference,amount,description,value_date,balance) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", ...r);
      await audit(h, user, "Imported bank CSV", b.bank, String(rows.length));
      const autoAdded = await applyBankRules(h, user, config, rows.map((r) => String(r[0])));
      return { ok: true, imported: rows.length, autoAdded };
    }
    case "saveBankRule": {
      const name = text(b.name);
      if (!name || name.length > 120) fail("Rule name required (up to 120 characters)");
      const value = text(b.value);
      if (!value || value.length > 200) fail("Enter the text the bank line must contain (up to 200 characters)");
      if (!["any", "in", "out"].includes(b.direction)) fail("Choose money in, money out or both");
      if (!["description", "reference", "either"].includes(b.field)) fail("Choose which bank line text the rule checks");
      if (!["contains", "equals", "starts"].includes(b.operator)) fail("Choose how the text is compared");
      if (b.auto !== undefined && typeof b.auto !== "boolean") fail("Invalid auto-add setting");
      if (b.active !== undefined && typeof b.active !== "boolean") fail("Invalid rule status");
      const priority = b.priority === undefined || b.priority === "" ? 100 : Number(b.priority);
      if (!Number.isInteger(priority) || priority < 0 || priority > 10000) fail("Priority must be a whole number from 0 to 10000");
      const bound = (v: unknown) => (v === undefined || v === null || v === "" ? null : minor(String(v)));
      const minAmount = bound(b.min_amount);
      const maxAmount = bound(b.max_amount);
      if ((minAmount !== null && minAmount < 0) || (maxAmount !== null && maxAmount < 0)) fail("Amount limits cannot be negative");
      if (minAmount !== null && maxAmount !== null && minAmount > maxAmount) fail("The minimum amount is larger than the maximum");
      const bankId = text(b.bank) || null;
      if (bankId) {
        const bank = await acct(bankId);
        if (bank?.type !== "Bank" || bank.currency !== "PKR") fail("Choose a PKR bank account, or all bank accounts");
      }
      const category = await acct(b.account);
      if (!category?.active || category.type === "Bank" || ["1100", "2000"].includes(category.id))
        fail("Choose an active expense, revenue, asset, liability or equity category");
      const id = b.id == null || b.id === "" ? null : text(b.id);
      const existing = id === null ? undefined : await h.one<BankRule>("SELECT * FROM bank_rules WHERE id=$1", id);
      if (id !== null && !existing) fail("Rule not found", 404);
      const ruleId = id ?? uid();
      const values = [ruleId, name, priority, bankId, b.direction, b.field, b.operator, value, minAmount, maxAmount, category!.id, text(b.memo), b.auto ?? existing?.auto ?? false, b.active ?? existing?.active ?? true];
      if (existing)
        await h.run("UPDATE bank_rules SET name=$2,priority=$3,bank=$4,direction=$5,field=$6,operator=$7,value=$8,min_amount=$9,max_amount=$10,account=$11,memo=$12,auto=$13,active=$14 WHERE id=$1", ...values);
      else
        await h.run("INSERT INTO bank_rules(id,name,priority,bank,direction,field,operator,value,min_amount,max_amount,account,memo,auto,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)", ...values);
      await audit(h, user, existing ? "Updated bank rule" : "Created bank rule", ruleId, name);
      return { ok: true, rule: ruleId };
    }
    case "deleteBankRule": {
      const rule = await h.one<BankRule>("DELETE FROM bank_rules WHERE id=$1 RETURNING *", String(b.id ?? ""));
      if (!rule) fail("Rule not found", 404);
      await audit(h, user, "Deleted bank rule", rule!.id, rule!.name);
      break;
    }
    case "reconcileStart": {
      const account = await acct(b.account);
      if (!account?.active || !reconcilable(account as { id: string; type: string })) fail("Choose an active PKR bank or credit card account to reconcile");
      date(b.statement_date);
      const ending = signedMinor(b.ending, "Enter the statement ending balance");
      if (await h.one("SELECT id FROM reconciliations WHERE account=$1 AND status='In progress'", account!.id))
        fail("A reconciliation for this account is already in progress; resume or discard it first");
      const last = await h.one<{ statement_date: string; ending: number }>(
        "SELECT statement_date, ending FROM reconciliations WHERE account=$1 AND status='Reconciled' ORDER BY statement_date DESC, finished DESC LIMIT 1",
        account!.id,
      );
      if (last && b.statement_date <= last.statement_date) fail(`The statement ending date must be after the last reconciled statement (${last.statement_date})`);
      const id = uid();
      await h.run(
        "INSERT INTO reconciliations(id,account,statement_date,beginning,ending,status,creator) VALUES($1,$2,$3,$4,$5,'In progress',$6)",
        id, account!.id, b.statement_date, last?.ending ?? 0, ending, user,
      );
      // Lines already matched to imported bank lines are ticked for the user (QBO does the same for bank-feed matches).
      await h.run(
        `INSERT INTO reconciliation_lines(reconciliation, ledger)
         SELECT $1, l.id FROM ledger l JOIN matches m ON m.ledger=l.id
         WHERE l.account=$2 AND l.date<=$3 AND NOT EXISTS (
           SELECT 1 FROM reconciliation_lines x JOIN reconciliations r ON r.id=x.reconciliation WHERE x.ledger=l.id AND r.status='Reconciled')`,
        id, account!.id, b.statement_date,
      );
      await audit(h, user, "Started reconciliation", id, JSON.stringify({ account: account!.id, statementDate: b.statement_date, ending }));
      return { ok: true, id };
    }
    case "reconcileSave":
    case "reconcileFinish": {
      const rec = await h.one<{ id: string; account: string; status: string; statement_date: string; beginning: number; ending: number }>(
        "SELECT * FROM reconciliations WHERE id=$1 FOR UPDATE", String(b.id ?? ""),
      );
      if (!rec) fail("Reconciliation not found", 404);
      if (rec!.status !== "In progress") fail("This reconciliation is already finished");
      const account = (await acct(rec!.account))!;
      if (b.statement_date !== undefined) {
        date(b.statement_date);
        const last = await h.one<{ statement_date: string }>(
          "SELECT statement_date FROM reconciliations WHERE account=$1 AND status='Reconciled' ORDER BY statement_date DESC LIMIT 1", rec!.account,
        );
        if (last && b.statement_date <= last.statement_date) fail(`The statement ending date must be after the last reconciled statement (${last.statement_date})`);
        rec!.statement_date = b.statement_date;
      }
      if (b.ending !== undefined) rec!.ending = signedMinor(b.ending, "Enter the statement ending balance");
      if (!Array.isArray(b.cleared) || b.cleared.length > 10000 || b.cleared.some((x: unknown) => typeof x !== "string")) fail("Invalid cleared transactions");
      const cleared = [...new Set(b.cleared as string[])];
      const lines = await h.all<{ id: string; debit: number; credit: number }>(
        `SELECT l.id, l.debit, l.credit FROM ledger l WHERE l.id=ANY($1::text[]) AND l.account=$2 AND l.date<=$3 AND NOT EXISTS (
           SELECT 1 FROM reconciliation_lines x JOIN reconciliations r ON r.id=x.reconciliation WHERE x.ledger=l.id AND r.status='Reconciled' AND r.id<>$4)`,
        cleared, rec!.account, rec!.statement_date, rec!.id,
      );
      if (lines.length !== cleared.length)
        fail("Some ticked transactions are not in this account, are dated after the statement ending date, or are already reconciled");
      const totals = summary(account as { id: string; type: string }, rec!, lines);
      const finish = b.action === "reconcileFinish";
      if (finish && totals.difference !== 0) fail("The difference must be 0.00 before you finish; tick more transactions or check the statement ending balance");
      await h.run("DELETE FROM reconciliation_lines WHERE reconciliation=$1", rec!.id);
      if (cleared.length)
        await h.run("INSERT INTO reconciliation_lines(reconciliation, ledger) SELECT $1, unnest($2::text[])", rec!.id, cleared);
      await h.run(
        `UPDATE reconciliations SET statement_date=$2, ending=$3${finish ? ", status='Reconciled', finisher=$4, finished=now()" : ""} WHERE id=$1`,
        ...(finish ? [rec!.id, rec!.statement_date, rec!.ending, user] : [rec!.id, rec!.statement_date, rec!.ending]),
      );
      await audit(h, user, finish ? "Finished reconciliation" : "Saved reconciliation for later", rec!.id, JSON.stringify({ cleared: cleared.length, ...totals }));
      return { ok: true, id: rec!.id, ...totals };
    }
    case "reconcileDiscard": {
      const rec = await h.one("DELETE FROM reconciliations WHERE id=$1 AND status='In progress' RETURNING id", String(b.id ?? ""));
      if (!rec) fail("Only a reconciliation in progress can be discarded");
      await audit(h, user, "Discarded reconciliation", rec!.id);
      break;
    }
    case "reconcileUndo": {
      if (!isOwner(config, user)) fail("Only an owner can undo a reconciliation", 403);
      const rec = await h.one<{ id: string; account: string; statement_date: string }>(
        "SELECT * FROM reconciliations WHERE id=$1 AND status='Reconciled'", String(b.id ?? ""),
      );
      if (!rec) fail("Reconciliation not found", 404);
      const later = await h.one(
        "SELECT id FROM reconciliations WHERE account=$1 AND id<>$2 AND (status='In progress' OR statement_date>$3)", rec!.account, rec!.id, rec!.statement_date,
      );
      if (later) fail("Only the latest reconciliation of an account can be undone, and not while another one is in progress");
      await h.run("UPDATE reconciliations SET status='In progress', finisher=NULL, finished=NULL WHERE id=$1", rec!.id);
      await audit(h, user, "Undid reconciliation", rec!.id, text(b.reason));
      break;
    }
    case "saveRecurring": {
      const name = text(b.name);
      if (!name || name.length > 120) fail("Template name required (up to 120 characters)");
      if (!["scheduled", "reminder", "unscheduled"].includes(b.mode)) fail("Choose Scheduled, Reminder or Unscheduled");
      const id = b.id == null || b.id === "" ? null : text(b.id);
      const existing = id === null ? undefined : await h.one<RecurringTemplate>("SELECT * FROM recurring_templates WHERE id=$1 FOR UPDATE", id);
      if (id !== null && !existing) fail("Template not found", 404);
      let template = existing?.template;
      let type = existing?.type;
      if (!existing) {
        const source = await doc(b.source);
        if (!source || ["Deleted", "Cancelled"].includes(source.status)) fail("Choose a saved transaction to make recurring");
        if (!RECURRING_TYPES.includes(source!.type)) fail(`A ${source!.type.toLowerCase()} cannot be made recurring`);
        const rows = LINE_DOCUMENT_TYPES.includes(source!.type) ? await h.all<DocumentLine>("SELECT * FROM document_lines WHERE document=$1 ORDER BY position", source!.id) : [];
        template = templateFrom(source!, rows);
        type = source!.type;
      }
      const mode = b.mode as RecurringTemplate["mode"];
      let interval = existing?.interval ?? "monthly";
      let every = existing?.every ?? 1;
      let start: string | null = null;
      let next: string | null = null;
      let end: string | null = null;
      if (mode !== "unscheduled") {
        if (!["daily", "weekly", "monthly", "yearly"].includes(b.interval)) fail("Choose how often it repeats");
        interval = b.interval;
        every = Number(b.every ?? 1);
        if (!Number.isInteger(every) || every < 1 || every > 365) fail("Repeat every 1 to 365 periods");
        start = date(b.start_date);
        // A blank next date restarts from the start date; omitted keeps the schedule's place.
        next = b.next_date
          ? date(b.next_date)
          : b.next_date === undefined && existing?.next_date && existing.start_date === start && existing.interval === interval && existing.every === every
            ? existing.next_date
            : start;
        if (next! < start!) fail("The next date cannot be before the start date");
        end = b.end_date ? date(b.end_date) : null;
        if (end && end < start!) fail("The end date cannot be before the start date");
      }
      if (await h.one("SELECT id FROM recurring_templates WHERE lower(name)=lower($1) AND id<>$2", name, id ?? ""))
        fail("A recurring template with this name already exists");
      const active = b.active === undefined ? existing?.active ?? true : b.active === true;
      const templateId = id ?? uid();
      if (existing)
        await h.run(
          "UPDATE recurring_templates SET name=$2,mode=$3,interval=$4,every=$5,start_date=$6,next_date=$7,end_date=$8,active=$9,last_error=NULL WHERE id=$1",
          templateId, name, mode, interval, every, start, next, end, active,
        );
      else
        await h.run(
          "INSERT INTO recurring_templates(id,name,type,mode,interval,every,start_date,next_date,end_date,active,template,creator) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
          templateId, name, type, mode, interval, every, start, next, end, active, JSON.stringify(template), user,
        );
      await audit(h, user, existing ? "Updated recurring template" : "Created recurring template", templateId, name);
      return { ok: true, template: templateId };
    }
    case "deleteRecurring": {
      const t = await h.one<RecurringTemplate>("DELETE FROM recurring_templates WHERE id=$1 RETURNING *", String(b.id ?? ""));
      if (!t) fail("Template not found", 404);
      await audit(h, user, "Deleted recurring template", t!.id, t!.name);
      break;
    }
    case "useRecurring": {
      const t = await h.one<RecurringTemplate>("SELECT * FROM recurring_templates WHERE id=$1 FOR UPDATE", String(b.id ?? ""));
      if (!t) fail("Template not found", 404);
      if (!t!.active) fail("This template is inactive; make it active first");
      const on = b.date ? date(b.date) : t!.mode === "reminder" && t!.next_date ? t!.next_date : pkToday();
      const document = await createFromTemplate(h, user, config, t!, on);
      // Using a due reminder (or a scheduled copy early) moves the schedule on.
      const next = t!.next_date && t!.start_date && t!.next_date <= on ? nextAfter(t!.start_date, t!.interval, t!.every, on) : t!.next_date;
      await h.run(
        "UPDATE recurring_templates SET next_date=$2, last_date=$3, last_document=$4, last_error=NULL, runs=runs+1, active=$5 WHERE id=$1",
        t!.id, next, on, document, !(next && t!.end_date && next > t!.end_date),
      );
      return { ok: true, document };
    }
    case "runRecurring": {
      const asOf = b.asOf ? date(b.asOf) : pkToday();
      if (asOf > pkToday()) fail("Recurring transactions cannot be created in advance");
      return { ok: true, ...(await processRecurring(h, config, asOf)) };
    }
    case "linkAttachment": {
      const document = text(b.document);
      if (!document) fail("Choose a transaction");
      await linkAttachments(h, user, config, document, [b.id], true);
      return { ok: true };
    }
    case "unlinkAttachment": {
      const a = await h.one<Attachment>("SELECT * FROM attachments WHERE id=$1 FOR UPDATE", String(b.id ?? ""));
      if (!a) fail("Attachment not found", 404);
      if (a!.uploader !== user && !isOwner(config, user)) fail("Only the person who uploaded this file or an owner can move it", 403);
      await h.run("UPDATE attachments SET document=NULL WHERE id=$1", a!.id);
      await audit(h, user, "Unlinked attachment", a!.document, a!.name);
      break;
    }
    case "deleteAttachment":
      return { ok: true, storageKey: await deleteAttachmentRecord(h, user, config, text(b.id)) };
    case "saveCustomReport": {
      const name = text(b.name);
      if (!name || name.length > 80) fail("Report name required (up to 80 characters)");
      if (!reportBySlug(String(b.base ?? ""))) fail("Choose a standard report to customise");
      const settings = cleanSettings(b.settings);
      if (typeof settings === "string") fail(settings);
      if (b.shared !== undefined && typeof b.shared !== "boolean") fail("Invalid sharing setting");
      const id = b.id == null || b.id === "" ? null : text(b.id);
      const existing = id === null ? undefined : await h.one<{ owner: string; base: string; shared: boolean }>("SELECT owner, base, shared FROM custom_reports WHERE id=$1 FOR UPDATE", id);
      if (id !== null && !existing) fail("Custom report not found", 404);
      if (existing && existing.owner !== user && !isOwner(config, user)) fail("Only the person who saved this report or an owner can change it; save it as a new report instead", 403);
      if (existing && existing.base !== b.base) fail("A custom report keeps its standard report");
      const owner = existing?.owner ?? user;
      if (await h.one("SELECT id FROM custom_reports WHERE owner=$1 AND lower(name)=lower($2) AND id<>$3", owner, name, id ?? ""))
        fail("You already have a custom report with this name");
      const reportId = id ?? uid();
      const shared = b.shared ?? existing?.shared ?? false;
      if (existing)
        await h.run("UPDATE custom_reports SET name=$2, settings=$3, shared=$4, updated=now() WHERE id=$1", reportId, name, JSON.stringify(settings), shared);
      else
        await h.run("INSERT INTO custom_reports(id,name,base,settings,owner,shared) VALUES($1,$2,$3,$4,$5,$6)", reportId, name, b.base, JSON.stringify(settings), owner, shared);
      await audit(h, user, existing ? "Updated custom report" : "Saved custom report", reportId, name);
      return { ok: true, report: reportId };
    }
    case "deleteCustomReport": {
      const r = await h.one<{ id: string; owner: string; name: string }>("SELECT id, owner, name FROM custom_reports WHERE id=$1", String(b.id ?? ""));
      if (!r) fail("Custom report not found", 404);
      if (r!.owner !== user && !isOwner(config, user)) fail("Only the person who saved this report or an owner can delete it", 403);
      await h.run("DELETE FROM custom_reports WHERE id=$1", r!.id);
      await audit(h, user, "Deleted custom report", r!.id, r!.name);
      break;
    }
    case "createEmployee": {
      if (!isOwner(config, user)) fail("Only an owner can add employees", 403);
      const name = text(b.name);
      const email = text(b.email);
      if (!name || name.length > 120) fail("Enter an employee name of up to 120 characters");
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) fail("Enter a valid email address");
      const id = uid();
      await h.run("INSERT INTO employees(id,name,email) VALUES($1,$2,$3)", id, name, email || null);
      await audit(h, user, "Created employee", id);
      return { ok: true, employee: id };
    }
    case "recordStockAdjustment": {
      if (!isOwner(config, user)) fail("Only an owner can adjust stock", 403);
      const item = text(b.item);
      if (!(await h.one("SELECT id FROM items WHERE id=$1 AND active AND type='stock'", item))) fail("Choose an active stock item");
      const day = date(b.date);
      if (Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day || day > pkToday()) fail("Enter a valid adjustment date up to today");
      const quantity = text(b.quantity);
      if (!/^-?\d{1,12}(\.\d{1,6})?$/.test(quantity) || !/[1-9]/.test(quantity)) fail("Enter a non-zero adjustment with up to six decimal places");
      const reason = text(b.reason);
      if (!reason || reason.length > 300) fail("Enter a reason of up to 300 characters");
      const cost = text(b.unitCost);
      if (quantity.startsWith("-") && cost) fail("FIFO determines the cost of stock removed");
      if (!quantity.startsWith("-") && !cost) fail("Enter the PKR cost per unit for stock added");
      const unitCost = cost ? minor(cost) : null;
      const id = uid();
      await h.run("INSERT INTO stock_adjustments(id,item,date,quantity,reason,creator,unit_cost) VALUES($1,$2,$3,$4,$5,$6,$7)", id, item, day, quantity, reason, user, unitCost);
      await audit(h, user, "Recorded stock adjustment", id);
      return { ok: true, adjustment: id };
    }
    case "saveMileageTrip": {
      const id = text(b.id);
      const existing = id ? await h.one<{ creator: string }>("SELECT creator FROM mileage_trips WHERE id=$1", id) : undefined;
      if (id && !existing) fail("Mileage trip not found", 404);
      if (existing && existing.creator !== user && !isOwner(config, user)) fail("Only the creator or an owner can edit this trip", 403);
      const day = date(b.date);
      if (Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) fail("Enter a valid date");
      const origin = text(b.origin);
      const destination = text(b.destination);
      const purpose = text(b.purpose);
      if (!origin || !destination || origin.length > 120 || destination.length > 120) fail("Enter an origin and destination of up to 120 characters each");
      if (!purpose || purpose.length > 300) fail("Enter a purpose of up to 300 characters");
      if (b.category !== "business" && b.category !== "personal") fail("Choose a trip category");
      const distance = /^(\d{1,4})(?:\.(\d{1,3}))?$/.exec(text(b.kilometres));
      if (!distance) return fail("Enter kilometres with up to three decimal places");
      const metres = Number(distance[1]) * 1000 + Number((distance[2] ?? "").padEnd(3, "0"));
      if (metres < 1) fail("Enter a positive distance");
      const trip = id || uid();
      if (existing)
        await h.run("UPDATE mileage_trips SET date=$2,origin=$3,destination=$4,metres=$5,purpose=$6,category=$7 WHERE id=$1", trip, day, origin, destination, metres, purpose, b.category);
      else
        await h.run("INSERT INTO mileage_trips(id,date,origin,destination,metres,purpose,category,creator) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", trip, day, origin, destination, metres, purpose, b.category, user);
      await audit(h, user, existing ? "Updated mileage trip" : "Recorded mileage trip", trip);
      return { ok: true, trip };
    }
    case "recordTimeActivity": {
      const employee = text(b.employee);
      if (!(await h.one("SELECT id FROM employees WHERE id=$1", employee))) fail("Choose an employee");
      const day = date(b.date);
      if (Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) fail("Enter a valid date");
      const minutes = Number(b.minutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) fail("Enter a duration of 1 to 1440 minutes");
      const description = text(b.description);
      if (description.length > 500) fail("Keep notes under 500 characters");
      const id = uid();
      await h.run("INSERT INTO time_activities(id,employee,date,minutes,description) VALUES($1,$2,$3,$4,$5)", id, employee, day, minutes, description);
      await audit(h, user, "Recorded time activity", id);
      return { ok: true, timeActivity: id };
    }
    case "createProject": {
      const name = text(b.name);
      if (!name || name.length > 120) fail("Enter a project name of up to 120 characters");
      if (await h.one("SELECT name FROM projects WHERE lower(name)=lower($1)", name)) fail("A project with that name already exists");
      await h.run("INSERT INTO projects(name) VALUES($1)", name);
      await audit(h, user, "Created project", name);
      return { ok: true, project: name };
    }
    case "saveCashPlanItem": {
      const description = text(b.description);
      if (!description || description.length > 120) fail("Description required (up to 120 characters)");
      date(b.date);
      const amount = minor(b.amount);
      if (amount <= 0) fail("Enter an amount above zero");
      if (!["in", "out"].includes(b.direction)) fail("Choose money in or money out");
      const repeat = b.repeat ?? "none";
      if (!["none", "weekly", "monthly"].includes(repeat)) fail("Choose how often it repeats");
      const until = repeat === "none" || !b.until ? null : date(b.until);
      if (until && until < b.date) fail("The end date cannot be before the first date");
      const id = b.id == null || b.id === "" ? null : text(b.id);
      const existing = id === null ? undefined : await h.one<{ creator: string }>("SELECT creator FROM cash_plan_items WHERE id=$1", id);
      if (id !== null && !existing) fail("Planned item not found", 404);
      if (existing && existing.creator !== user && !isOwner(config, user)) fail("Only the person who added this item or an owner can change it", 403);
      const itemId = id ?? uid();
      if (existing)
        await h.run("UPDATE cash_plan_items SET date=$2, description=$3, amount=$4, direction=$5, repeat=$6, until=$7 WHERE id=$1", itemId, b.date, description, amount, b.direction, repeat, until);
      else
        await h.run("INSERT INTO cash_plan_items(id,date,description,amount,direction,repeat,until,creator) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", itemId, b.date, description, amount, b.direction, repeat, until, user);
      await audit(h, user, existing ? "Updated planned cash item" : "Added planned cash item", itemId, description);
      return { ok: true, item: itemId };
    }
    case "deleteCashPlanItem": {
      const item = await h.one<{ id: string; creator: string; description: string }>("SELECT id, creator, description FROM cash_plan_items WHERE id=$1", String(b.id ?? ""));
      if (!item) fail("Planned item not found", 404);
      if (item!.creator !== user && !isOwner(config, user)) fail("Only the person who added this item or an owner can delete it", 403);
      await h.run("DELETE FROM cash_plan_items WHERE id=$1", item!.id);
      await audit(h, user, "Deleted planned cash item", item!.id, item!.description);
      break;
    }
    case "runBankRules": {
      const autoAdded = await applyBankRules(h, user, config, null);
      return { ok: true, autoAdded };
    }
    case "bankCategorize": {
      const categorized = await bankCategorize(h, user, b);
      if (!config.approvals && categorized.document) await completeDocument(h, user, config, String(categorized.document));
      return categorized;
    }
    case "match": {
      if (
        await h.one(
          "SELECT c.statement FROM bank_categories c JOIN documents d ON c.document=d.id WHERE c.statement=$1 AND d.status NOT IN ('Cancelled','Reversed','Deleted')",
          String(b.statement ?? ""),
        )
      )
        fail("This bank row already has a categorized journal; post or cancel that draft first");
      const s = await h.one("SELECT * FROM statements WHERE id=$1", String(b.statement ?? ""));
      const l = await h.one("SELECT * FROM ledger WHERE id=$1", String(b.ledger ?? ""));
      if (!s || !l || s.bank !== l.account || s.amount !== l.debit - l.credit) fail("Bank and signed PKR amounts must match exactly");
      await h.run("INSERT INTO matches(statement,ledger) VALUES($1,$2)", s!.id, l!.id);
      await audit(h, user, "Confirmed bank match", s!.id, l!.id);
      break;
    }
    case "export":
      await audit(h, user, "Exported data", "backup");
      break;
    default:
      fail("Unknown action");
  }
  return { ok: true };
}

async function nextDocumentNumber(h: H, type: string) {
  const counter = await h.one<{ number: string }>(
    `INSERT INTO document_counters(type,last_number) VALUES($1,1)
     ON CONFLICT (type) DO UPDATE SET last_number=document_counters.last_number+1
     RETURNING last_number::text AS number`,
    type,
  );
  return DOCUMENT_PREFIX[type] + "-" + counter!.number.padStart(6, "0");
}

async function validateDocumentLines(h: H, type: string, input: unknown, existing?: Doc): Promise<DocumentLine[]> {
  if (!LINE_DOCUMENT_TYPES.includes(type) || !Array.isArray(input) || input.length < 1 || input.length > MAX_DOCUMENT_LINES)
    return fail("This transaction requires 1 to 100 product or service lines");
  const lines = input.map((row, index): DocumentLine => {
    if (!row || typeof row !== "object" || Array.isArray(row)) fail("Invalid document line");
    const description = text(row.description);
    const quantity = text(row.quantity);
    const rate = minor(row.rate);
    const amount = lineAmount(quantity, rate);
    if (!description) fail("Enter a description for each line");
    if (amount === undefined) return fail("Enter a positive quantity with up to six decimals and a valid line amount");
    return { position: index + 1, item: text(row.item) || null, description, quantity, rate, amount, account: text(row.account), game: text(row.game) };
  });
  const accounts = [...new Set(lines.map((line) => line.account))];
  const validAccounts = await h.all("SELECT id FROM accounts WHERE id=ANY($1::text[]) AND active AND type=$2", accounts, lineAccountType(type));
  if (validAccounts.length !== accounts.length) fail("Choose an active " + lineAccountType(type).toLowerCase() + " account for each line");

  const items = [...new Set(lines.flatMap((line) => line.item ? [line.item] : []))];
  if (items.length) {
    const valid = await h.all(
      "SELECT id FROM items WHERE id=ANY($1::text[]) AND (active OR EXISTS (SELECT 1 FROM document_lines WHERE document=$2 AND item=items.id))",
      items,
      existing?.id ?? null,
    );
    if (valid.length !== items.length) fail("Choose an active catalog item or clear the item selection");
  }
  return lines;
}

function splitPosting(d: Doc, rows: DocumentLine[]): [string, number, number, string | null][] {
  const invoice = d.type === "Invoice";
  const control = invoice ? "1100" : d.type === "Bill" ? "2000" : d.data.bank!;
  let running = 0;
  let previousBase = 0;
  const splits = rows.map((row): [string, number, number, string | null] => {
    running += row.amount;
    const nextBase = convert(running, d.currency === "PKR" ? "1" : d.data.rate);
    const amount = nextBase - previousBase;
    previousBase = nextBase;
    return [row.account, invoice ? 0 : amount, invoice ? amount : 0, row.game || d.data.game || null];
  });
  if (!splits.length || running !== d.amount || previousBase !== d.base) fail("Document lines must match the transaction total");
  const offset: [string, number, number, string | null] = [control, invoice ? d.base : 0, invoice ? 0 : d.base, d.data.game || null];
  return invoice ? [offset, ...splits] : [...splits, offset];
}

async function validateRefund(h: H, d: { related?: string; party: string | null; currency: string; account?: string | null; rate?: string; amount: number; id: string }) {
  const sale = d.related ? await h.one<Doc>("SELECT * FROM documents WHERE id=$1", d.related) : undefined;
  if (!sale || sale.type !== "Sales receipt" || sale.status !== "Posted" || sale.party !== d.party ||
      sale.currency !== d.currency || sale.data.account !== d.account || sale.data.rate !== d.rate) {
    fail("Choose a posted sales receipt with the same customer, currency, rate and income account");
  }
  const refunded = await h.one<{ total: number }>(
    "SELECT COALESCE(SUM(amount),0) total FROM documents WHERE type='Refund receipt' AND status='Posted' AND data->>'related'=$1 AND id<>$2",
    d.related, d.id,
  );
  if (refunded!.total + d.amount > sale!.amount) fail("Refund exceeds the remaining sales receipt amount");
}

async function validateDelayedSource(h: H, d: { id: string; type: string; party: string | null; currency: string; amount: number; data: DocData }) {
  const id = d.data.delayedSource;
  if (!id) return;
  const source = await h.one<Doc>("SELECT * FROM documents WHERE id=$1", id);
  const expected = d.type === "Invoice" ? "Delayed charge" : d.type === "Customer credit" ? "Delayed credit" : "";
  if (!source || source.type !== expected || source.status !== "Approved" || source.party !== d.party ||
      source.currency !== d.currency || source.amount !== d.amount || source.data.account !== d.data.account ||
      source.data.rate !== d.data.rate) fail("The transaction must match its approved delayed charge or credit");
  if (d.type === "Invoice" && d.data.related !== id) fail("Select the delayed charge as the invoice source");
  if (await h.one("SELECT id FROM documents WHERE data->>'delayedSource'=$1 AND id<>$2 AND status NOT IN ('Cancelled','Deleted','Reversed')", id, d.id))
    fail("This delayed charge or credit is already in use");
}

async function createOrEdit(h: H, user: string, config: Company, b: Body): Promise<Body> {
  let existing: Doc | undefined;
  if (b.action === "edit") {
    existing = await h.one<Doc>("SELECT * FROM documents WHERE id=$1", String(b.id ?? ""));
    if (!existing || !["Draft", "Submitted", "Approved"].includes(existing.status)) fail("Posted or reversed transactions cannot be edited");
    if (existing!.creator !== user) fail("Only the initiator can edit this transaction");
    if (existing!.type !== b.type) fail("Document type cannot be changed");
    const children = await h.all(
      "SELECT id FROM documents WHERE status NOT IN ('Cancelled','Deleted') AND (data->>'related'=$1 OR data->>'fulfilment'=$1 OR data->>'delayedSource'=$1)",
      b.id,
    );
    if (children.length)
      fail("Linked downstream documents exist; cancel their unposted drafts or review the cycle before changing this source");
  }
  const type: string = b.type;
  if (b.demoKey) {
    if (!config.testMode || !/^[-A-Z0-9]{1,50}$/.test(b.demoKey)) fail("Invalid demo identifier");
    if (await h.one("SELECT id FROM documents WHERE number=$1", "DEMO-" + b.demoKey)) return { ok: true };
  }
  if (!ALL_TYPES.includes(type)) fail("Invalid document type");
  if (type === "Journal" && b.currency !== "PKR") fail("Manual journals must use PKR");
  if (["Payment", "Receipt", "Supplier credit", "Customer credit"].includes(type) && !b.related)
    fail("This release requires a related bill or invoice; advances are not enabled");
  const minimalPurchase = truthy(b.purchaseMinimal);
  const preinvoice = minimalPurchase && ["Supplier quotation", "Order", "Acceptance"].includes(type);
  if (minimalPurchase) {
    b.game = "";
    if (preinvoice) {
      b.account = null;
      // Item receipts carry an as-of exchange rate for stock valuation; they remain non-posting.
      b.rate = type === "Acceptance"
        ? (config.rates || []).filter((r) => r.currency === b.currency && r.date <= b.date)
          .sort((a, z) => z.date.localeCompare(a.date))[0]?.rate ?? ""
        : "";
    } else if (type === "Bill") {
      if (b.currency === "PKR") b.rate = "1";
      else {
        const rate = (config.rates || [])
          .filter((r) => r.currency === b.currency && r.date <= b.date)
          .sort((a, z) => z.date.localeCompare(a.date))[0];
        if (!rate) fail("Set a " + b.currency + " exchange rate in Settings → Exchange rates for this invoice date first");
        b.rate = rate!.rate;
      }
    } else if (type === "Payment") {
      const invoice = await h.one<Doc>("SELECT data FROM documents WHERE id=$1", String(b.related || ""));
      if (invoice) b.rate = invoice.data.rate;
    }
  }
  const documentLines = b.documentLines === undefined
    ? undefined
    : await validateDocumentLines(h, type, b.documentLines, existing);
  if (documentLines) {
    const total = documentLines.reduce((sum, row) => sum + row.amount, 0);
    if (total > MAX_DOCUMENT_AMOUNT) fail("Amount too large");
    b.amount = (total / 100).toFixed(2);
    b.account = documentLines[0].account;
  } else if (existing && await h.one("SELECT 1 FROM document_lines WHERE document=$1 LIMIT 1", existing.id)) {
    fail("Include the existing document lines when editing this transaction");
  }
  const chosenAccount = b.account ? await h.one("SELECT * FROM accounts WHERE id=$1", String(b.account)) : undefined;
  if (["Bill", "Expense", "Supplier credit"].includes(type) && chosenAccount?.type !== "Expense") fail("Choose an expense account");
  if (["Invoice", "Customer credit"].includes(type) && chosenAccount?.type !== "Revenue") fail("Choose a revenue account");
  if (["Payment", "Receipt", "Expense", "Transfer"].includes(type)) {
    const bank = await h.one("SELECT * FROM accounts WHERE id=$1", String(b.bank ?? ""));
    if (bank?.type !== "Bank" || bank.currency !== b.currency) fail("Choose a bank account matching document currency");
    if (type === "Transfer" && (chosenAccount?.type !== "Bank" || chosenAccount.currency !== b.currency))
      fail("Transfers in this release require matching account currencies");
  }
  const extra = ADDITIONAL_FORMS[type];
  if (extra) {
    if (!chosenAccount?.active || !isAdditionalAccount(type, chosenAccount as { id: string; type: string; currency?: string | null; credit_card?: boolean }, b.currency))
      fail("Choose a valid active " + extra.accountLabel.toLowerCase());
    if (extra.bankLabel) {
      const bank = await h.one<{ id: string; type: string; currency: string; credit_card?: boolean }>("SELECT * FROM accounts WHERE id=$1 AND active", String(b.bank ?? ""));
      if (!bank || (type === "Credit card credit" ? !isCreditCard(bank, b.currency) : bank.type !== "Bank" || bank.currency !== b.currency))
        fail("Choose an active payment or deposit account matching the transaction currency");
    }
    if (extra.party && !b.party) fail("Select a customer");
    if (type === "Cheque" && !text(b.reference)) fail("Enter a cheque number");
    if (!extra.bankLabel) b.bank = null;
  }
  if (type === "Journal") {
    if (!text(b.description)) fail("JV adjustment reason is required");
    if (!Array.isArray(b.lines) || b.lines.length < 2 || b.lines.length > 100) fail("JV requires 2 to 100 adjustment lines");
    const jl = posting({ type: "Journal", base: 0, data: { lines: b.lines } });
    if (jl.some((l) => !l[1] && !l[2])) fail("Every JV line needs a debit or credit");
    for (const l of jl) if (!(await h.one("SELECT id FROM accounts WHERE id=$1 AND active", l[0]))) fail("Unknown JV account");
    const total = jl.reduce((sum, l) => sum + l[1], 0);
    if (total <= 0 || total > 1000000000000) fail("Invalid JV total");
    b.amount = (total / 100).toFixed(2);
  }
  const amount = minor(b.amount);
  if (!amount) fail("Amount must be positive");
  date(b.date);
  const rawTerms = b.terms === undefined ? existing?.data.terms ?? "" : text(b.terms);
  let terms: PaymentTerm | undefined;
  let due = b.due || b.date;
  if (rawTerms) {
    if (!hasPaymentTerms(type) || !isPaymentTerm(rawTerms)) return fail("Choose valid payment terms for an invoice or bill");
    terms = rawTerms;
    due = dueDateForTerm(b.date, terms);
    if (!due) fail("Payment terms require a valid transaction date and due date");
  }
  date(due);
  if (!["PKR", "USD", "AED"].includes(b.currency)) fail("Invalid currency");
  const base = preinvoice ? 0 : convert(amount, b.currency === "PKR" ? "1" : b.rate);
  if (["Bill", "Invoice", "Payment", "Receipt", "Supplier credit", "Customer credit"].includes(type) && !b.party)
    fail("Select a customer or supplier");
  if (type === "Bill" && !b.reference) fail("Supplier invoice reference required");
  if (type === "Bill" && !b.related && !text(b.reason)) fail("Direct bill requires an exception reason");
  if (["Payment", "Receipt"].includes(type) && !text(b.evidence)) fail("Record execution reference or receipt evidence");
  if (["Supplier credit", "Customer credit", "Acceptance", "Order"].includes(type) && !b.related) fail("Related document required");
  const delayedSource = b.delayedSource === undefined ? existing?.data.delayedSource ?? "" : text(b.delayedSource);
  if (delayedSource && documentLines?.some((line) => line.account !== b.account)) fail("Use the delayed charge income account on every line");
  if (!(type === "Invoice" && delayedSource) && (WORKFLOW_TYPES.includes(type) || truthy(b.workflow))) await validateFlow(h, type, b);
  if (b.party) {
    const party = await h.one("SELECT * FROM parties WHERE id=$1", String(b.party));
    if (!party) fail("Unknown party");
    if (extra?.party && party!.type !== extra.party) fail("Select the correct customer");
    if (!party!.active && existing?.party !== party!.id) {
      const source = b.related ? await h.one<Doc>("SELECT * FROM documents WHERE id=$1", String(b.related)) : undefined;
      const settlement =
        !!source &&
        source.party === party!.id &&
        source.status === "Posted" &&
        ((["Payment", "Supplier credit"].includes(type) && source.type === "Bill") ||
          (["Receipt", "Customer credit"].includes(type) && source.type === "Invoice") ||
          (type === "Refund receipt" && source.type === "Sales receipt"));
      if (!settlement) fail("This supplier/customer is deleted; restore it before creating new transactions");
    }
  }
  const id = existing ? existing.id : uid();
  if (type === "Refund receipt") await validateRefund(h, {
    id, amount, party: b.party, currency: b.currency, account: b.account, related: b.related, rate: b.currency === "PKR" ? "1" : b.rate,
  });
  const lines: JournalLine[] = Array.isArray(b.lines)
    ? b.lines.map((l: JournalLine) => ({ account: String(l.account), memo: text(l.memo), debit: String(l.debit ?? "0"), credit: String(l.credit ?? "0") }))
    : [];
  const data: DocData = {
    bankStatement: existing ? existing.data.bankStatement || null : null,
    demoKey: b.demoKey || null,
    preinvoice,
    purchaseMinimal: minimalPurchase,
    workflow: truthy(b.workflow),
    fulfilment: b.fulfilment || "",
    description: text(b.description) || documentLines?.[0].description || "",
    account: b.account ?? null,
    bank: b.bank,
    rate: b.currency === "PKR" ? "1" : b.rate,
    due,
    ...(terms && { terms }),
    memo: b.memo === undefined ? existing?.data.memo : text(b.memo),
    customerMessage: hasCustomerMessage(type)
      ? (b.customerMessage === undefined ? existing?.data.customerMessage : text(b.customerMessage))
      : undefined,
    game: text(b.game),
    department: text(b.department),
    related: b.related || "",
    delayedSource: delayedSource || undefined,
    reference: text(b.reference),
    reason: text(b.reason),
    evidence: text(b.evidence),
    quantity: text(b.quantity),
    lines,
  };
  await validateDelayedSource(h, { id, type, party: b.party || null, currency: b.currency, amount, data });
  const key = type === "Bill" ? b.party + ":" + text(b.reference).toLowerCase() : null;
  if (existing) {
    const changed = await h.run(
      "UPDATE documents SET date=$1,status='Draft',party=$2,currency=$3,amount=$4,base=$5,data=$6,invoice_key=$7,version=version+1 WHERE id=$8 AND version=$9",
      b.date,
      b.party || null,
      b.currency,
      amount,
      base,
      JSON.stringify(data),
      key,
      id,
      existing.version,
    );
    if (!changed) fail("Document changed since opening; refresh and try again");
    await audit(
      h,
      user,
      "Edit attempted; approval reset on successful update",
      id,
      JSON.stringify({ before: existing, after: { date: b.date, party: b.party, currency: b.currency, amount, base, data } }),
    );
  } else {
    const number = b.demoKey ? "DEMO-" + b.demoKey : await nextDocumentNumber(h, type);
    await h.run(
      "INSERT INTO documents(id,number,type,date,status,party,currency,amount,base,data,creator,invoice_key) VALUES($1,$2,$3,$4,'Draft',$5,$6,$7,$8,$9,$10,$11)",
      id,
      number,
      type,
      b.date,
      b.party || null,
      b.currency,
      amount,
      base,
      JSON.stringify(data),
      user,
      key,
    );
    await audit(h, user, "Created draft", id);
  }
  if (documentLines) {
    if (existing) await h.run("DELETE FROM document_lines WHERE document=$1", id);
    await h.run(
      `INSERT INTO document_lines(document,position,item,description,quantity,rate,amount,account,game)
       SELECT $1,position,item,description,quantity,rate,amount,account,game
       FROM jsonb_to_recordset($2::jsonb) AS line(position integer,item text,description text,quantity text,rate bigint,amount bigint,account text,game text)`,
      id, JSON.stringify(documentLines),
    );
  }
  return { ok: true, document: id };
}

/**
 * Single-user mode: walks a saved document through Submitted → Approved → Posted in the same
 * database transaction, running every normal check (linked documents, closed periods, balanced
 * postings, invoice ≤ PO…). If any check fails, the whole save is rolled back and the error shown.
 */
async function completeDocument(h: H, user: string, config: Company, id: string) {
  const status = async () => (await h.one<Doc>("SELECT status, type FROM documents WHERE id=$1", id))!;
  let d = await status();
  if (d.status === "Draft") {
    await transition(h, user, config, { id, next: "Submitted" }, { auto: true });
    d = await status();
  }
  if (d.status === "Submitted") {
    await transition(h, user, config, { id, next: "Approved", reason: "Approved on save (single-user mode)" }, { auto: true });
    d = await status();
  }
  if (d.status === "Approved" && POSTING_TYPES.includes(d.type)) await transition(h, user, config, { id, next: "Posted" }, { auto: true });
}

async function transition(h: H, user: string, config: Company, b: Body, opts: { auto?: boolean } = {}) {
  const d = await h.one<Doc>("SELECT * FROM documents WHERE id=$1", String(b.id ?? ""));
  if (!d) fail("Document missing");
  const x = d!.data;
  // With approvals off there is no separate approver: anyone who can create an entry can complete it.
  const approvalsOn = config.approvals === true && !opts.auto;
  if (approvalsOn && ["Submitted", "Posted", "Cancelled", "Reversed"].includes(b.next) && d!.creator !== user)
    fail("Only the initiator can submit, post or correct this transaction");
  if (approvalsOn && b.next === "Approved" && !isOwner(config, user)) fail("Only the owner can approve this transaction");

  if (b.next === "Submitted" && d!.status === "Draft") {
    await h.run("UPDATE documents SET status='Submitted', version=version+1 WHERE id=$1 AND status='Draft'", d!.id);
    await audit(h, user, "Submitted", d!.id);
  } else if (b.next === "Approved" && d!.status === "Submitted") {
    await validateDelayedSource(h, d!);
    if (!(d!.type === "Invoice" && x.delayedSource) && (x.workflow || WORKFLOW_TYPES.includes(d!.type)))
      await validateFlow(h, d!.type, { ...x, party: d!.party, currency: d!.currency, amount: (d!.amount / 100).toFixed(2) });
    if (approvalsOn && d!.creator === user && !config.override) fail("Owner self-approval is not enabled");
    if (x.related) {
      const related = await h.one<Doc>("SELECT * FROM documents WHERE id=$1", x.related);
      if (!related || !["Approved", "Posted"].includes(related.status)) fail("Related document must be approved");
      if (related!.currency !== d!.currency) fail("Related document currencies must agree");
      if (d!.type === "Order" && !["Request", "Supplier quotation"].includes(related!.type)) fail("Order must reference an approved supplier quotation");
      if (d!.type === "Acceptance" && related!.type !== "Order") fail("Acceptance must reference an order");
    }
    await h.run("UPDATE documents SET status='Approved', version=version+1 WHERE id=$1 AND status='Submitted'", d!.id);
    await audit(h, user, "Owner approval", d!.id, text(b.reason));
  } else if (b.next === "Posted" && d!.status === "Approved") {
    if (await h.one("SELECT month FROM periods WHERE month=$1 AND closed", d!.date.slice(0, 7))) fail("Accounting period is closed");
    await validateDelayedSource(h, d!);
    if (d!.type === "Refund receipt") await validateRefund(h, { ...x, id: d!.id, amount: d!.amount, party: d!.party, currency: d!.currency });
    const rows = POSTING_TYPES.includes(d!.type) && LINE_DOCUMENT_TYPES.includes(d!.type)
      ? await h.all<DocumentLine>("SELECT * FROM document_lines WHERE document=$1 ORDER BY position", d!.id)
      : [];
    const lines = rows.length
      ? splitPosting(d!, rows)
      : posting(d!).map(([account, debit, credit]) => [account, debit, credit, x.game ?? null] as const);
    let bankStatement: Row | undefined;
    if (x.bankStatement) {
      bankStatement = await h.one("SELECT * FROM statements WHERE id=$1", x.bankStatement);
      if (!bankStatement || (await h.one("SELECT statement FROM matches WHERE statement=$1", x.bankStatement)))
        fail("Imported bank row is missing or already matched");
      const bankLines = lines.filter((l) => l[0] === bankStatement!.bank);
      if (bankLines.length !== 1 || bankLines[0][1] - bankLines[0][2] !== bankStatement!.amount)
        fail("Bank journal must agree with the original imported amount and bank");
    }
    for (const [account] of lines)
      if (!(await h.one("SELECT id FROM accounts WHERE id=$1 AND active", account))) fail("Invalid posting account");

    if (["Payment", "Receipt", "Supplier credit", "Customer credit"].includes(d!.type) && x.related) {
      const target = await h.one<Doc>("SELECT * FROM documents WHERE id=$1", x.related);
      if (
        !target ||
        target.status !== "Posted" ||
        target.party !== d!.party ||
        target.currency !== d!.currency ||
        target.type !== (["Payment", "Supplier credit"].includes(d!.type) ? "Bill" : "Invoice")
      )
        fail("Allocation requires a posted bill/invoice for the same party and currency");
      if (target!.data.rate !== x.rate)
        fail("Different settlement rate requires an exchange adjustment; use same rate in this testing release");
    }
    if (d!.type === "Bill" && x.related) {
      const order = await h.one<Doc>("SELECT * FROM documents WHERE id=$1", x.related);
      if (!order || order.type !== "Order" || order.status !== "Approved" || order.currency !== d!.currency)
        fail("Bill must reference an approved order in the same currency");
      const billed = await h.one<{ total: number }>(
        "SELECT COALESCE(SUM(amount),0) AS total FROM documents WHERE type='Bill' AND status='Posted' AND data->>'related'=$1",
        order!.id,
      );
      if (billed!.total + d!.amount > order!.amount) fail("Bill exceeds order balance");
    }

    for (let i = 0; i < lines.length; i++) {
      const [account, debit, credit, game] = lines[i];
      await h.run(
        "INSERT INTO ledger(id,document,date,account,debit,credit,game,department) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        d!.id + "-" + i,
        d!.id,
        d!.date,
        account,
        debit,
        credit,
        game,
        x.department ?? null,
      );
    }
    if (["Payment", "Receipt", "Supplier credit", "Customer credit"].includes(d!.type) && x.related)
      await h.run("INSERT INTO allocations(id,source,target,amount) VALUES($1,$2,$3,$4)", d!.id, d!.id, x.related, d!.amount);
    if (bankStatement) {
      const i = lines.findIndex((l) => l[0] === bankStatement!.bank);
      await h.run("INSERT INTO matches(statement,ledger) VALUES($1,$2)", bankStatement.id, d!.id + "-" + i);
    }
    const changed = await h.run("UPDATE documents SET status='Posted', version=version+1 WHERE id=$1 AND status='Approved'", d!.id);
    if (!changed) fail("Duplicate record or already processed action");
    await audit(h, user, "Posted", d!.id);
  } else if (b.next === "Reversed" && d!.status === "Posted") {
    if (!text(b.reason)) fail("Reversal reason required");
    date(b.date);
    if (await h.one("SELECT month FROM periods WHERE month=$1 AND closed", String(b.date).slice(0, 7))) fail("Reversal date is closed");
    if (d!.type === "Sales receipt" && await h.one("SELECT id FROM documents WHERE type='Refund receipt' AND status='Posted' AND data->>'related'=$1", d!.id))
      fail("Reverse posted refunds before reversing this sales receipt");
    if (await h.one("SELECT id FROM allocations WHERE target=$1 OR source=$1", d!.id))
      fail("Allocated documents require manual correction review; reversal blocked");
    await h.run(
      "INSERT INTO ledger(id,document,date,account,debit,credit,game,department) SELECT id||'-R',document,$1,account,credit,debit,game,department FROM ledger WHERE document=$2",
      b.date,
      d!.id,
    );
    await h.run("UPDATE documents SET status='Reversed', version=version+1 WHERE id=$1 AND status='Posted'", d!.id);
    await audit(h, user, "Reversed", d!.id, text(b.reason));
  } else if (b.next === "Cancelled" && ["Draft", "Submitted", "Approved"].includes(d!.status)) {
    if (["Delayed charge", "Delayed credit"].includes(d!.type) &&
        await h.one("SELECT id FROM documents WHERE data->>'delayedSource'=$1 AND status NOT IN ('Cancelled','Deleted','Reversed')", d!.id))
      fail("Cancel or reverse the linked transaction first");
    await h.run("UPDATE documents SET status='Cancelled', version=version+1 WHERE id=$1 AND status NOT IN ('Posted','Reversed')", d!.id);
    await audit(h, user, "Cancelled", d!.id);
  } else if (b.next === "Posted" && d!.status === "Posted") {
    // Idempotent retry of an already-posted document.
  } else fail("Invalid state transition");
}

async function reclassify(h: H, user: string, b: Body): Promise<Body> {
  const { lines, from, to } = b;
  const reason = text(b.reason);
  if (!reason || reason.length > 500) fail("Enter a reason of up to 500 characters");
  if (!Array.isArray(lines) || !lines.length || lines.length > MAX_RECLASSIFY_LINES ||
      lines.some((id) => typeof id !== "string" || !id) || new Set(lines).size !== lines.length)
    fail(`Select up to ${MAX_RECLASSIFY_LINES} distinct posting lines`);
  if (typeof from !== "string" || typeof to !== "string" || from === to) fail("Choose a different destination account");
  const accounts = await h.all<{ id: string; type: string; active: boolean }>(
    "SELECT id, type, active FROM accounts WHERE id IN ($1,$2)", from, to,
  );
  const source = accounts.find((account) => account.id === from);
  const target = accounts.find((account) => account.id === to);
  if (!source || !target?.active || !reclassifiableAccount(source) || source.type !== target.type)
    fail("Choose an active destination of the same income or expense account type");

  const selected = await h.all<LedgerLine & { closed: boolean; moved: boolean }>(
    `SELECT l.*, EXISTS (SELECT 1 FROM periods p WHERE p.month=left(l.date,7) AND p.closed) AS closed,
       EXISTS (SELECT 1 FROM ledger offset_line WHERE offset_line.id=l.id || $3) AS moved
     FROM ledger l JOIN documents d ON d.id=l.document
     WHERE l.id=ANY($1::text[]) AND l.account=$2 AND d.status='Posted' AND right(l.id,length($3))<>$3
     ORDER BY d.id,l.id FOR UPDATE OF d`,
    lines, from, RECLASSIFY_OFFSET,
  );
  if (selected.length !== lines.length || selected.some((line) => line.moved))
    fail("One or more posting lines changed. Refresh and select them again", 409);
  if (selected.some((line) => line.closed)) fail("Accounting period is closed");

  // Offset the original category and repost its exact amounts on the same date and dimensions.
  // The normal reversal path reverses all these entries together with the source document.
  await h.run(
    `INSERT INTO ledger(id,document,date,account,debit,credit,game,department)
     SELECT l.id || $2,l.document,l.date,l.account,l.credit,l.debit,l.game,l.department
     FROM ledger l WHERE l.id=ANY($1::text[])
     UNION ALL
     SELECT l.id || $3,l.document,l.date,$4,l.debit,l.credit,l.game,l.department
     FROM ledger l WHERE l.id=ANY($1::text[])`,
    lines, RECLASSIFY_OFFSET, RECLASSIFY_DESTINATION, to,
  );
  const documents = [...new Set(selected.map((line) => line.document))];
  await h.run("UPDATE documents SET version=version+1 WHERE id=ANY($1::text[])", documents);
  for (const id of documents) {
    await audit(h, user, "Reclassified transaction", id, JSON.stringify({
      from, to, reason, lines: selected.filter((line) => line.document === id).map((line) => line.id),
    }));
  }
  return { ok: true, count: selected.length };
}

async function bankCategorize(h: H, user: string, b: Body): Promise<Body> {
  const statement = await h.one("SELECT * FROM statements WHERE id=$1", String(b.statement ?? ""));
  if (!statement || (await h.one("SELECT statement FROM matches WHERE statement=$1", String(b.statement))))
    fail("Bank row is missing or already matched");
  const bank = await h.one("SELECT * FROM accounts WHERE id=$1", statement!.bank);
  if (bank?.currency !== "PKR") fail("Only PKR bank rows are supported");
  const category = await h.one("SELECT * FROM accounts WHERE id=$1 AND active", String(b.account ?? ""));
  if (!category || category.type === "Bank" || ["1100", "2000"].includes(category.id))
    fail("Select an expense, revenue, asset, liability or equity category; match customer/supplier payments to their existing entries");
  const old = await h.one<Doc>("SELECT d.* FROM bank_categories c JOIN documents d ON d.id=c.document WHERE c.statement=$1", statement!.id);
  if (old && !["Cancelled", "Reversed", "Deleted"].includes(old.status)) return { ok: true, document: old.id };
  const id = uid();
  const amount = Math.abs(statement!.amount);
  const positive = statement!.amount > 0;
  const value = (amount / 100).toFixed(2);
  const data: DocData = {
    bankStatement: statement!.id,
    description: text(b.description) || statement!.description || statement!.reference,
    reference: statement!.reference,
    rate: "1",
    due: statement!.date,
    game: "",
    department: "",
    lines: [
      { account: statement!.bank, debit: positive ? value : "0", credit: positive ? "0" : value },
      { account: category!.id, debit: positive ? "0" : value, credit: positive ? value : "0" },
    ],
  };
  if (old) await h.run("DELETE FROM bank_categories WHERE statement=$1", statement!.id);
  await h.run(
    "INSERT INTO documents(id,number,type,date,status,currency,amount,base,data,creator) VALUES($1,$2,'Journal',$3,'Draft','PKR',$4,$5,$6,$7)",
    id,
    await nextDocumentNumber(h, "Journal"),
    statement!.date,
    amount,
    amount,
    JSON.stringify(data),
    user,
  );
  await h.run("INSERT INTO bank_categories(statement,document) VALUES($1,$2)", statement!.id, id);
  await audit(h, user, "Categorized imported bank row", id, JSON.stringify({ statement: statement!.id, account: category!.id, ...(b.rule ? { rule: String(b.rule) } : {}) }));
  return { ok: true, document: id };
}

/**
 * Links attachments to a transaction. Before a first save the form uploads files unlinked and sends
 * their ids; only the uploader's own unlinked files can be claimed that way. `move` (the Receipts
 * page) also lets the uploader or an owner move a linked file.
 */
async function linkAttachments(h: H, user: string, config: Company, document: string, ids: unknown[], move = false) {
  if (ids.length > MAX_ATTACHMENTS_PER_DOCUMENT || ids.some((x) => typeof x !== "string")) fail("Invalid attachments");
  const d = await h.one<Doc>("SELECT id, status FROM documents WHERE id=$1", document);
  if (!d || d.status === "Deleted") fail("Transaction not found", 404);
  const rows = await h.all<Attachment>("SELECT * FROM attachments WHERE id=ANY($1::text[]) FOR UPDATE", ids);
  if (rows.length !== new Set(ids).size) fail("Attachment not found", 404);
  for (const a of rows) {
    const mine = a.uploader === user || isOwner(config, user);
    if (move ? !mine : a.uploader !== user || a.document) fail("You can only attach your own new uploads");
  }
  const count = await h.one<{ n: number }>("SELECT count(*)::int n FROM attachments WHERE document=$1 AND NOT (id=ANY($2::text[]))", document, ids);
  if (count!.n + rows.length > MAX_ATTACHMENTS_PER_DOCUMENT) fail(`A transaction can have up to ${MAX_ATTACHMENTS_PER_DOCUMENT} attachments`);
  await h.run("UPDATE attachments SET document=$1 WHERE id=ANY($2::text[])", document, ids);
  for (const a of rows) await audit(h, user, "Attached file", document, a.name);
}

/** Records a file already stored under `key` (called by POST /api/attachments after the upload). */
export async function recordAttachment(user: string, f: { key: string; name: string; contentType: string; size: number; document?: string | null }): Promise<Attachment> {
  const config = await requireMember();
  return transaction(async (tx) => {
    const h = helpers(tx);
    if (!ATTACHMENT_TYPES[f.contentType]) fail("Upload a PDF, JPEG, PNG, WEBP or HEIC file");
    if (!Number.isInteger(f.size) || f.size <= 0 || f.size > MAX_ATTACHMENT_BYTES) fail("Files can be up to 4 MB");
    const id = uid();
    await h.run(
      "INSERT INTO attachments(id,key,name,content_type,size,document,uploader) VALUES($1,$2,$3,$4,$5,NULL,$6)",
      id, f.key, safeName(f.name), f.contentType, f.size, user,
    );
    if (f.document) await linkAttachments(h, user, config, f.document, [id]);
    else await audit(h, user, "Uploaded receipt", id, safeName(f.name));
    return (await h.one<Attachment>("SELECT * FROM attachments WHERE id=$1", id))!;
  });
}

/** Deletes an attachment's row (uploader or owner) and returns its storage key for the caller to remove. */
export async function removeAttachment(user: string, id: string): Promise<string> {
  const config = await requireMember();
  return transaction((tx) => deleteAttachmentRecord(helpers(tx), user, config, id));
}

async function deleteAttachmentRecord(h: H, user: string, config: Company, id: string) {
  const a = await h.one<Attachment>("SELECT * FROM attachments WHERE id=$1 FOR UPDATE", id);
  if (!a) return fail("Attachment not found", 404);
  if (a.uploader !== user && !isOwner(config, user)) fail("Only the person who uploaded this file or an owner can delete it", 403);
  await h.run("DELETE FROM attachments WHERE id=$1", id);
  await audit(h, user, "Deleted attachment", a.document ?? a.id, a.name);
  return a.key;
}

/** An attachment's metadata for a signed-in member (GET /api/attachments/<id>). */
export async function getAttachment(id: string): Promise<Attachment> {
  await requireMember();
  const a = await helpers(getPool()).one<Attachment>("SELECT * FROM attachments WHERE id=$1", id);
  if (!a) fail("Attachment not found", 404);
  return a!;
}

/** The create-body of a saved transaction, for a recurring template. */
function templateFrom(d: Doc, rows: DocumentLine[]): Body {
  const x = d.data;
  return {
    type: d.type,
    party: d.party ?? "",
    currency: d.currency,
    rate: x.rate ?? "1",
    amount: (d.amount / 100).toFixed(2),
    account: x.account ?? "",
    bank: x.bank ?? "",
    description: x.description ?? "",
    memo: x.memo ?? "",
    customerMessage: x.customerMessage ?? "",
    terms: x.terms ?? "",
    game: x.game ?? "",
    department: x.department ?? "",
    reference: x.reference ?? "",
    reason: x.reason ?? "",
    lines: x.lines ?? [],
    ...(rows.length
      ? { documentLines: rows.map((l) => ({ item: l.item, description: l.description, quantity: l.quantity, rate: (l.rate / 100).toFixed(2), account: l.account, game: l.game ?? "" })) }
      : {}),
  };
}

/** Creates (and, with approvals off, posts) one copy of a template dated `on`. */
async function createFromTemplate(h: H, user: string, config: Company, t: RecurringTemplate, on: string): Promise<string> {
  const body: Body = { ...t.template, action: "create", date: on, due: undefined };
  // Bills are unique per supplier reference and cheques need a number: suffix the date.
  if (["Bill", "Cheque"].includes(t.type)) body.reference = `${text(t.template.reference) || "REC"}-${on}`;
  const saved = await createOrEdit(h, user, config, body);
  const id = String(saved.document);
  if (!config.approvals) await completeDocument(h, user, config, id);
  await audit(h, user, "Created from recurring template", id, t.name);
  return id;
}

/**
 * Creates every due copy of active Scheduled templates up to `asOf` (at most MAX_CATCH_UP per
 * template), as the template's creator. A template that fails (inactive account, closed period…)
 * keeps its date and records the error; the others still run.
 */
async function processRecurring(h: H, config: Company, asOf: string): Promise<{ created: number; failed: number }> {
  const due = await h.all<RecurringTemplate>(
    "SELECT * FROM recurring_templates WHERE active AND mode='scheduled' AND next_date<=$1 ORDER BY next_date, name FOR UPDATE",
    asOf,
  );
  let created = 0;
  let failed = 0;
  for (const t of due) {
    let next = t.next_date!;
    let last: { date: string; document: string } | undefined;
    let error: string | null = null;
    let count = 0;
    while (next <= asOf && (!t.end_date || next <= t.end_date) && count < MAX_CATCH_UP) {
      await h.run("SAVEPOINT recurring_copy");
      try {
        const document = await createFromTemplate(h, t.creator, config, t, next);
        await h.run("RELEASE SAVEPOINT recurring_copy");
        last = { date: next, document };
        count++;
        next = nextAfter(t.start_date!, t.interval, t.every, next);
      } catch (e) {
        if ((e as { code?: string }).code === "40001") throw e; // serialization failure: let transaction() retry
        await h.run("ROLLBACK TO SAVEPOINT recurring_copy");
        error = e instanceof ValidationError ? e.message : toHttpError(e).error;
        failed++;
        break;
      }
    }
    created += count;
    const ended = !!t.end_date && next > t.end_date;
    await h.run(
      "UPDATE recurring_templates SET next_date=$2, last_date=COALESCE($3,last_date), last_document=COALESCE($4,last_document), last_error=$5, runs=runs+$6, active=$7 WHERE id=$1",
      t.id, next, last?.date ?? null, last?.document ?? null, error, count, !ended,
    );
  }
  if (created || failed) await audit(h, "scheduler", "Ran recurring transactions", null, JSON.stringify({ asOf, created, failed }));
  return { created, failed };
}

/** Scheduled run (Inngest, src/server/inngest.ts): creates every due recurring transaction as of today in Pakistan. */
export async function runScheduledRecurring(): Promise<{ created: number; failed: number }> {
  await requireMember();
  return transaction(async (tx) => {
    const h = helpers(tx);
    const config = (await loadCompany(h))!;
    return processRecurring(h, config, pkToday());
  });
}

/**
 * Categorises bank rows that are still For review (not matched, no live categorised entry) whose
 * first matching rule has auto-add on. Rows in a closed period, or whose rule points at an inactive
 * category, are left for review. With approvals off the entry posts, as a manual Categorise does.
 */
async function applyBankRules(h: H, user: string, config: Company, ids: string[] | null): Promise<number> {
  const rules = await h.all<BankRule>("SELECT r.* FROM bank_rules r JOIN accounts a ON a.id=r.account WHERE r.active AND a.active");
  if (!rules.some((r) => r.auto)) return 0;
  const rows = await h.all<{ id: string; bank: string; date: string; amount: number; reference: string; description: string }>(
    `SELECT s.* FROM statements s JOIN accounts b ON b.id=s.bank AND b.currency='PKR'
     WHERE NOT EXISTS (SELECT 1 FROM matches m WHERE m.statement=s.id)
       AND NOT EXISTS (SELECT 1 FROM bank_categories c JOIN documents d ON d.id=c.document WHERE c.statement=s.id AND d.status NOT IN ('Cancelled','Reversed','Deleted'))
       AND NOT EXISTS (SELECT 1 FROM periods p WHERE p.month=left(s.date,7) AND p.closed)
       ${ids ? "AND s.id=ANY($1::text[])" : ""}
     ORDER BY s.date, s.reference`,
    ...(ids ? [ids] : []),
  );
  let added = 0;
  for (const row of rows) {
    const rule = findRule(rules, row);
    if (!rule?.auto) continue;
    const r = await bankCategorize(h, user, { statement: row.id, account: rule.account, description: rule.memo, rule: rule.id });
    if (!config.approvals) await completeDocument(h, user, config, String(r.document));
    added++;
  }
  if (added) await audit(h, user, "Applied bank rules", null, String(added));
  return added;
}

const PARENTS: Record<string, string[]> = {
  RFQ: ["Request"],
  Order: ["Supplier quotation"],
  Acceptance: ["Order"],
  Bill: ["Order"],
  Payment: ["Bill"],
  "Supplier credit": ["Bill"],
  "Sales order": ["Sales quotation"],
  Delivery: ["Sales order"],
  Invoice: ["Sales order"],
  Receipt: ["Invoice"],
  "Customer credit": ["Invoice"],
};

async function validateFlow(h: H, type: string, b: Body) {
  const expected = PARENTS[type];
  if (expected) {
    const prev = await h.one<Doc>("SELECT * FROM documents WHERE id=$1", String(b.related || ""));
    if (!prev || !expected.includes(prev.type) || !["Approved", "Posted"].includes(prev.status))
      fail("Complete and approve the previous step: " + expected.join(" / "));
    if (["Payment", "Receipt", "Supplier credit", "Customer credit"].includes(type) && prev!.status !== "Posted")
      fail("The source bill or invoice must be posted");
    if (prev!.currency !== b.currency) fail("Workflow currencies must match");
    if (prev!.party && prev!.party !== b.party) fail("Use the same supplier or customer as the source");
    if (minor(b.amount) > prev!.amount) fail("Amount exceeds the approved source");
  }
  if (type !== "Request" && !b.party) fail("Select a supplier or customer");
  if (b.party) {
    const p = await h.one("SELECT * FROM parties WHERE id=$1", String(b.party));
    const sales = ["Sales quotation", "Sales order", "Delivery", "Invoice", "Receipt", "Customer credit"].includes(type);
    if (!p || p.type !== (sales ? "Customer" : "Supplier")) fail("Select the correct " + (sales ? "customer" : "supplier"));
  }
  if (type === "Bill" || type === "Invoice") {
    const f = await h.one<Doc>("SELECT * FROM documents WHERE id=$1", String(b.fulfilment || ""));
    if (!f || f.type !== (type === "Bill" ? "Acceptance" : "Delivery") || f.status !== "Approved" || f.data.related !== b.related)
      fail("Approve and select the matching goods receipt or delivery first");
    if (f!.party !== b.party || f!.currency !== b.currency) fail("Fulfilment supplier and currency must match");
    if (minor(b.amount) > f!.amount) fail("Invoice exceeds selected goods receipt or delivery value");
  }
}

// ---------------------------------------------------------------------------------------
// Testing-mode tools: demo data loader, demo cleanup/restore, Purchase & JV reset/restore
// ---------------------------------------------------------------------------------------

async function seedDemo(user: string, group: number, seedDate: string): Promise<Body> {
  const h = helpers(getPool());
  const saved = await h.one<{ data: { date: string; groups: number[] } }>("SELECT data FROM settings WHERE id='demo-v1'");
  const meta = saved ? saved.data : { date: seedDate, groups: [] as number[] };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) fail("Valid demo date required");
  const month = meta.date.slice(0, 7);
  const day = month + "-01";
  if (await h.one("SELECT month FROM periods WHERE month=$1 AND closed", month)) fail("Demo month is closed; reopen it before loading samples");
  if (!saved) await h.run("INSERT INTO settings(id,data) VALUES('demo-v1',$1) ON CONFLICT (id) DO NOTHING", JSON.stringify(meta));
  if (meta.groups.includes(group)) return { ok: true, alreadyLoaded: true };

  const run = (body: Body) => transaction((tx) => applyAction(tx, user, body));
  const byNumber = (n: string) => h.one<Doc>("SELECT * FROM documents WHERE number=$1", n);
  const doc = async (key: string, type: string, amount: string, extra: Body = {}, state = "Posted"): Promise<string> => {
    const number = "DEMO-" + key;
    let d = await byNumber(number);
    if (!d) {
      await run({
        action: "create",
        demoKey: key,
        type,
        amount,
        date: day,
        due: day,
        currency: "PKR",
        rate: "1",
        account: "5000",
        bank: "DEMO-BANK-PKR",
        description: "[DEMO] " + key + " — fictional system testing record",
        reason: "DEMO owner test",
        reference: "DEMO-" + key,
        evidence: "DEMO-EXECUTION-" + key,
        ...extra,
      });
      d = await byNumber(number);
    }
    if (state === "Draft") return d!.id;
    if (["Supplier quotation", "Order", "Acceptance"].includes(type) && state === "Posted") state = "Approved";
    if (d!.status === "Draft") await run({ action: "transition", id: d!.id, next: "Submitted" });
    if (state === "Submitted") return d!.id;
    d = await byNumber(number);
    if (d!.status === "Submitted") await run({ action: "transition", id: d!.id, next: "Approved", reason: "DEMO: owner-approved fictional testing data" });
    if (state === "Posted") {
      d = await byNumber(number);
      if (d!.status === "Approved") await run({ action: "transition", id: d!.id, next: "Posted" });
    }
    return d!.id;
  };
  const supplier = "DEMO-SUPPLIER";
  const customer = "DEMO-CUSTOMER";

  if (group === 0) {
    await transaction(async (tx) => {
      const t = helpers(tx);
      const company = (await loadCompany(t))!;
      company.demoActive = true;
      await saveCompany(t, company);
      await t.run("INSERT INTO parties(id,name,type,email) VALUES($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING", supplier, "[DEMO] Pixel Supply Studio", "Supplier", "supplier@example.invalid");
      await t.run("INSERT INTO parties(id,name,type,email) VALUES($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING", customer, "[DEMO] Arcade Publishing", "Customer", "customer@example.invalid");
      for (const c of ["PKR", "USD", "AED"])
        await t.run("INSERT INTO accounts(id,name,type,currency) VALUES($1,$2,'Bank',$3) ON CONFLICT (id) DO NOTHING", "DEMO-BANK-" + c, "[DEMO] Test bank " + c, c);
      await t.run("INSERT INTO accounts(id,name,type,currency) VALUES('DEMO-CASH','[DEMO] Petty cash','Bank','PKR') ON CONFLICT (id) DO NOTHING");
      await t.run("INSERT INTO accounts(id,name,type) VALUES('DEMO-ACCRUAL','[DEMO] Accrued expenses','Liability') ON CONFLICT (id) DO NOTHING");
    });
    const company = (await loadCompany(h))!;
    for (const [currency, rate] of [["USD", "278"], ["AED", "76"]])
      if (!(company.rates || []).some((r) => r.currency === currency && r.date <= day)) await run({ action: "exchangeRate", currency, date: day, rate });
    const latest = (await loadCompany(h))!;
    for (const [currency, amount] of [["PKR", "500000"], ["USD", "2000"], ["AED", "3000"]]) {
      const rate =
        currency === "PKR"
          ? "1"
          : latest.rates!.filter((r) => r.currency === currency && r.date <= day).sort((a, b) => b.date.localeCompare(a.date))[0].rate;
      const value = (convert(minor(amount), rate) / 100).toFixed(2);
      await doc("OPENING-" + currency, "Journal", value, {
        lines: [
          { account: "DEMO-BANK-" + currency, debit: value, credit: "0", memo: "DEMO opening bank funds" },
          { account: "3000", debit: "0", credit: value, memo: "DEMO fictional capital" },
        ],
      });
    }
  } else if (group === 1) {
    const p = { party: supplier, purchaseMinimal: true, workflow: true };
    const quote = await doc("PUR-QUOTATION", "Supplier quotation", "100000", { ...p, quantity: "100" });
    const order = await doc("PUR-ORDER", "Order", "100000", { ...p, related: quote, quantity: "100" });
    const grn = await doc("PUR-GRN", "Acceptance", "100000", { ...p, related: order, quantity: "100" });
    const bill = await doc("PUR-INVOICE", "Bill", "100000", { ...p, related: order, fulfilment: grn, account: "5000", quantity: "100" });
    await doc("PUR-PAYMENT-40000", "Payment", "40000", { ...p, related: bill });
    await doc("PUR-PAYMENT-DRAFT", "Payment", "60000", { ...p, related: bill }, "Draft");
    await doc("QUOTATION-DRAFT", "Supplier quotation", "25000", p, "Draft");
  } else if (group === 2) {
    const c = { party: customer, account: "4000", workflow: true };
    const quote = await doc("SALES-QUOTATION", "Sales quotation", "150000", c, "Approved");
    const order = await doc("SALES-ORDER", "Sales order", "150000", { ...c, related: quote }, "Approved");
    const delivery = await doc("SALES-DELIVERY", "Delivery", "150000", { ...c, related: order }, "Approved");
    const invoice = await doc("SALES-INVOICE", "Invoice", "150000", {
      ...c,
      related: order,
      fulfilment: delivery,
      game: "DEMO Crossy Quest",
      department: "Publishing",
    });
    await doc("SALES-RECEIPT-100000", "Receipt", "100000", { party: customer, related: invoice });
    await doc("SALES-RECEIPT-DRAFT", "Receipt", "50000", { party: customer, related: invoice }, "Draft");
    await doc("SALES-QUOTATION-DRAFT", "Sales quotation", "80000", { party: customer, account: "4000" }, "Draft");
  } else if (group === 3) {
    await doc("OPERATING-EXPENSE", "Expense", "15000", { account: "5000", game: "DEMO Crossy Quest", department: "Operations" });
    await doc("ACCRUAL-JV", "Journal", "5000", {
      lines: [
        { account: "5000", debit: "5000", credit: "0", memo: "DEMO service accrued" },
        { account: "DEMO-ACCRUAL", debit: "0", credit: "5000", memo: "DEMO accrued liability" },
      ],
    });
    await doc("BANK-TRANSFER", "Transfer", "10000", { account: "DEMO-CASH" });
    await doc("JV-DRAFT", "Journal", "500", { lines: [{ account: "5100", debit: "500", credit: "0" }, { account: "5000", debit: "0", credit: "500" }] }, "Draft");
    await doc("EXPENSE-AWAITING-APPROVAL", "Expense", "750", { account: "5100" }, "Submitted");
    await h.run("INSERT INTO budgets(id,month,account,game,amount) VALUES('DEMO-BUDGET-OPERATING',$1,'5000','',25000000) ON CONFLICT (id) DO NOTHING", month);
    await h.run("INSERT INTO budgets(id,month,account,game,amount) VALUES('DEMO-BUDGET-FEES',$1,'5100','',3000000) ON CONFLICT (id) DO NOTHING", month);
  } else if (group === 4) {
    const p = { party: supplier, currency: "USD", purchaseMinimal: true, workflow: true };
    const quote = await doc("USD-QUOTATION", "Supplier quotation", "100", p);
    const order = await doc("USD-ORDER", "Order", "100", { ...p, related: quote });
    const grn = await doc("USD-GRN", "Acceptance", "100", { ...p, related: order });
    const invoice = await doc("USD-INVOICE", "Bill", "100", { ...p, related: order, fulfilment: grn, account: "5100" });
    await doc("USD-PAYMENT", "Payment", "100", { ...p, related: invoice, bank: "DEMO-BANK-USD" });
  } else if (group === 5) {
    for (const [key, amount, document, matched] of [
      ["OPENING", "500000", "OPENING-PKR", true],
      ["PAYMENT", "-40000", "PUR-PAYMENT-40000", true],
      ["RECEIPT", "100000", "SALES-RECEIPT-100000", true],
      ["EXPENSE", "-15000", "OPERATING-EXPENSE", false],
    ] as [string, string, string, boolean][]) {
      const reference = "DEMO-STMT-" + key;
      const find = () => h.one("SELECT id FROM statements WHERE reference=$1 AND bank='DEMO-BANK-PKR'", reference);
      let stmt = await find();
      if (!stmt) {
        await run({ action: "statement", bank: "DEMO-BANK-PKR", rows: [{ date: day, reference, amount }] });
        stmt = await find();
      }
      if (matched && !(await h.one("SELECT statement FROM matches WHERE statement=$1", stmt!.id))) {
        const line = await h.one(
          "SELECT l.id FROM ledger l JOIN documents d ON d.id=l.document WHERE d.number=$1 AND l.account='DEMO-BANK-PKR'",
          "DEMO-" + document,
        );
        await run({ action: "match", statement: stmt!.id, ledger: line!.id });
      }
    }
    const total = await h.one<{ difference: number }>(
      "SELECT COALESCE(SUM(l.debit-l.credit),0) AS difference FROM ledger l JOIN documents d ON d.id=l.document WHERE d.number LIKE 'DEMO-%'",
    );
    if (total!.difference !== 0) fail("Demo trial balance does not balance");
    await run({ action: "demoBankCredits", date: day });
  } else fail("Invalid demo step");

  meta.groups.push(group);
  await transaction(async (tx) => {
    const t = helpers(tx);
    await t.run("UPDATE settings SET data=$1 WHERE id='demo-v1'", JSON.stringify(meta));
    await audit(t, user, "Loaded fictional demo group", String(group), "DEMO-v1 only; existing records preserved");
  });
  return { ok: true, group, date: meta.date, complete: meta.groups.length === 6 };
}

const ARCHIVE_COLUMN = /^[a-z_]+$/;
async function insertRecords(h: H, table: string, records: Row[]) {
  for (const record of records) {
    const keys = Object.keys(record);
    if (!keys.every((k) => ARCHIVE_COLUMN.test(k))) fail("Invalid archive schema");
    const values = keys.map((k) => (record[k] !== null && typeof record[k] === "object" ? JSON.stringify(record[k]) : record[k]));
    await h.run(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((_, i) => "$" + (i + 1)).join(",")})`, ...values);
  }
}
async function deleteRecords(h: H, table: string, key: string, ids: string[]) {
  if (ids.length) await h.run(`DELETE FROM ${table} WHERE ${key} = ANY($1::text[])`, ids);
}
const allowReset = (h: H) => h.run("SELECT set_config('erp.allow_reset','on',true)");

async function demoCleanup(user: string, mode: "restore" | "preview" | "remove"): Promise<Body> {
  return transaction(async (tx) => {
    const h = helpers(tx);
    const company = (await loadCompany(h))!;
    if (!company.testMode) fail("Demo cleanup is available only in testing mode");
    if (!isOwner(company, user)) fail("Owner access required", 403);
    if (mode === "restore") {
      if (company.demoActive) fail("Demo data is already active");
      if (!company.demoArchive) fail("No demo archive is available");
      const row = await h.one<{ data: { records: Record<string, Row[]>; counts: Body; demoMeta: unknown } }>(
        "SELECT data FROM settings WHERE id=$1",
        company.demoArchive,
      );
      if (!row) fail("Demo archive is missing");
      const archive = row!.data;
      for (const table of ["accounts", "parties", "documents", "document_lines", "ledger", "allocations", "statements", "matches", "bank_categories", "budgets"])
        await insertRecords(h, table, archive.records[table] || []);
      if (archive.demoMeta) await h.run("INSERT INTO settings(id,data) VALUES('demo-v1',$1)", JSON.stringify(archive.demoMeta));
      company.demoActive = true;
      await saveCompany(h, company);
      await audit(h, user, "Restored archived demo dataset", company.demoArchive!, JSON.stringify(archive.counts));
      return { ok: true, restored: archive.counts };
    }
    const state: Record<string, Row[]> = {};
    for (const t of ["documents", "document_lines", "ledger", "allocations", "statements", "matches", "bank_categories", "budgets", "accounts", "parties"])
      state[t] = await h.all("SELECT * FROM " + t);
    const demo = state.documents.filter((d) => String(d.number).startsWith("DEMO-") || d.data?.demoKey);
    const ids = new Set(demo.map((d) => d.id));
    const other = state.documents.filter((d) => !ids.has(d.id));
    if (other.some((d) => ids.has(d.data?.related) || ids.has(d.data?.fulfilment) || ids.has(d.data?.delayedSource)))
      fail("A non-demo document links to the demo cycle; cleanup stopped to protect your records");
    if (state.allocations.some((a) => ids.has(a.source) !== ids.has(a.target))) fail("A non-demo allocation links to a demo transaction; cleanup stopped");
    const ledger = state.ledger.filter((l) => ids.has(l.document));
    const lids = new Set(ledger.map((l) => l.id));
    if (await h.one("SELECT ledger FROM reconciliation_lines WHERE ledger=ANY($1::text[]) LIMIT 1", [...lids]))
      fail("Some of these transactions are ticked in a bank reconciliation; undo or discard that reconciliation first");
    const statements = state.statements.filter((s) => String(s.reference).startsWith("DEMO-STMT-"));
    const sids = new Set(statements.map((s) => s.id));
    if (state.matches.some((m) => sids.has(m.statement) && !lids.has(m.ledger)))
      fail("A demo bank row is matched to a non-demo ledger entry; cleanup stopped");
    if (state.bank_categories.some((c) => sids.has(c.statement) && !ids.has(c.document)))
      fail("A non-demo categorized journal uses a demo statement; cleanup stopped");
    const usedAccounts = new Set(state.ledger.filter((l) => !ids.has(l.document)).map((l) => l.account));
    for (const d of other) {
      usedAccounts.add(d.data?.account);
      usedAccounts.add(d.data?.bank);
      for (const l of d.data?.lines || []) usedAccounts.add(l.account);
    }
    for (const s of state.statements.filter((s) => !sids.has(s.id))) usedAccounts.add(s.bank);
    for (const b of state.budgets.filter((b) => !String(b.id).startsWith("DEMO-"))) usedAccounts.add(b.account);
    for (const line of state.document_lines) if (!ids.has(line.document)) usedAccounts.add(line.account);
    for (const item of await h.all("SELECT income_account, expense_account FROM items")) {
      usedAccounts.add(item.income_account);
      usedAccounts.add(item.expense_account);
    }
    for (const rule of await h.all("SELECT bank, account FROM bank_rules")) {
      usedAccounts.add(rule.bank);
      usedAccounts.add(rule.account);
    }
    const crmCustomers = new Set((await h.all<{ customer: string }>(
      "SELECT customer FROM opportunities WHERE customer IS NOT NULL UNION SELECT customer FROM leads WHERE customer IS NOT NULL UNION SELECT customer FROM customer_agreements UNION SELECT customer FROM appointments WHERE customer IS NOT NULL",
    )).map(({ customer }) => customer));
    const records: Record<string, Row[]> = {
      documents: demo,
      document_lines: state.document_lines.filter((line) => ids.has(line.document)),
      ledger,
      allocations: state.allocations.filter((a) => ids.has(a.source) || ids.has(a.target)),
      statements,
      matches: state.matches.filter((m) => sids.has(m.statement) || lids.has(m.ledger)),
      bank_categories: state.bank_categories.filter((c) => ids.has(c.document) || sids.has(c.statement)),
      budgets: state.budgets.filter((b) => String(b.id).startsWith("DEMO-BUDGET-")),
      accounts: state.accounts.filter((a) => String(a.id).startsWith("DEMO-") && !usedAccounts.has(a.id)),
      parties: state.parties.filter((p) => String(p.id).startsWith("DEMO-") && !crmCustomers.has(p.id) && !other.some((d) => d.party === p.id)),
    };
    const counts = Object.fromEntries(Object.entries(records).map(([k, v]) => [k, v.length]));
    if (mode === "preview") return { ok: true, counts, preservedDocuments: other.length, recoverable: true };
    if (!Object.values(counts).some((n) => n > 0)) {
      company.demoActive = false;
      await saveCompany(h, company);
      return { ok: true, alreadyRemoved: true, counts };
    }
    const demoMeta = await h.one("SELECT data FROM settings WHERE id='demo-v1'");
    const archiveId = "demo-archive-" + uid();
    const archive = { created: new Date().toISOString(), records, counts, demoMeta: demoMeta?.data ?? null };
    company.demoActive = false;
    company.demoArchive = archiveId;
    company.demoCleanedAt = archive.created;
    await h.run("INSERT INTO settings(id,data) VALUES($1,$2)", archiveId, JSON.stringify(archive));
    await allowReset(h);
    for (const [table, key] of [
      ["matches", "statement"],
      ["bank_categories", "statement"],
      ["allocations", "id"],
      ["ledger", "id"],
      ["documents", "id"],
      ["statements", "id"],
      ["budgets", "id"],
      ["parties", "id"],
      ["accounts", "id"],
    ])
      await deleteRecords(h, table, key, records[table].map((r) => r[key]));
    await h.run("DELETE FROM settings WHERE id='demo-v1'");
    await saveCompany(h, company);
    await audit(h, user, "Removed demo dataset from active books (recoverable archive)", archiveId, JSON.stringify({ counts, preservedDocuments: other.length }));
    return { ok: true, counts, preservedDocuments: other.length, recoverable: true };
  });
}

async function resetPurchaseJV(user: string, mode: "restore" | "preview" | "remove"): Promise<Body> {
  return transaction(async (tx) => {
    const h = helpers(tx);
    const config = (await loadCompany(h))!;
    if (!isOwner(config, user)) fail("Owner access required", 403);
    if (!config.testMode) fail("Bulk transaction reset is available only in testing mode");
    if (mode === "restore") {
      if (!config.purchaseJVArchive) fail("No Purchase/JV archive is available");
      const saved = await h.one<{ data: { records: Record<string, Row[]>; counts: Body } }>("SELECT data FROM settings WHERE id=$1", config.purchaseJVArchive);
      if (!saved) fail("Reset archive is missing");
      const archive = saved!.data;
      for (const table of ["documents", "document_lines", "ledger", "allocations", "matches", "bank_categories"]) await insertRecords(h, table, archive.records[table] || []);
      await audit(h, user, "Restored Purchase and JV testing reset", config.purchaseJVArchive!, JSON.stringify(archive.counts));
      return { ok: true, counts: archive.counts };
    }
    const state: Record<string, Row[]> = {};
    for (const table of ["documents", "document_lines", "ledger", "allocations", "matches", "bank_categories"]) state[table] = await h.all("SELECT * FROM " + table);
    const types = ["Request", "RFQ", "Supplier quotation", "Order", "Acceptance", "Bill", "Payment", "Supplier credit", "Journal"];
    const documents = state.documents.filter((d) => types.includes(d.type));
    const ids = new Set(documents.map((d) => d.id));
    const other = state.documents.filter((d) => !ids.has(d.id));
    if (other.some((d) => ids.has(d.data?.related) || ids.has(d.data?.fulfilment) || ids.has(d.data?.delayedSource))) fail("Another module links to these entries; reset stopped to protect it");
    if (state.allocations.some((a) => ids.has(a.source) !== ids.has(a.target))) fail("Another module has an allocation to these entries; reset stopped");
    const ledger = state.ledger.filter((l) => ids.has(l.document));
    const lids = new Set(ledger.map((l) => l.id));
    if (await h.one("SELECT ledger FROM reconciliation_lines WHERE ledger=ANY($1::text[]) LIMIT 1", [...lids]))
      fail("Some of these transactions are ticked in a bank reconciliation; undo or discard that reconciliation first");
    const records: Record<string, Row[]> = {
      documents,
      document_lines: state.document_lines.filter((line) => ids.has(line.document)),
      ledger,
      allocations: state.allocations.filter((a) => ids.has(a.source) || ids.has(a.target)),
      matches: state.matches.filter((m) => lids.has(m.ledger)),
      bank_categories: state.bank_categories.filter((c) => ids.has(c.document)),
    };
    const counts = Object.fromEntries(Object.entries(records).map(([k, v]) => [k, v.length]));
    if (mode === "preview") return { ok: true, counts, preservedDocuments: other.length };
    if (!documents.length) return { ok: true, alreadyRemoved: true, counts };
    const id = "purchase-jv-archive-" + uid();
    const archive = { created: new Date().toISOString(), records, counts };
    config.purchaseJVArchive = id;
    config.purchaseJVResetAt = archive.created;
    await h.run("INSERT INTO settings(id,data) VALUES($1,$2)", id, JSON.stringify(archive));
    await allowReset(h);
    for (const [table, key] of [
      ["matches", "statement"],
      ["bank_categories", "statement"],
      ["allocations", "id"],
      ["ledger", "id"],
      ["documents", "id"],
    ])
      await deleteRecords(h, table, key, records[table].map((r) => r[key]));
    await saveCompany(h, config);
    await audit(h, user, "Cleared Purchase cycle and JV testing entries (recoverable)", id, JSON.stringify({ counts, preservedDocuments: other.length }));
    return { ok: true, counts, preservedDocuments: other.length, recoverable: true };
  });
}

/** Maps any thrown error to an HTTP status and user-facing message. */
export function toHttpError(error: unknown): { status: number; error: string } {
  if (error instanceof ValidationError) return { status: error.status, error: error.message };
  const e = error as { code?: string; message?: string };
  if (e?.code === "23505") return { status: 400, error: "Duplicate record or already processed action" };
  if (e?.code === "23514" || e?.code === "P0001") return { status: 400, error: e.message ?? "Rule violation" };
  if (e?.code === "23503") return { status: 400, error: "This record is linked to other entries" };
  console.error("[erp] unexpected error", error);
  return { status: 500, error: "Something went wrong. Please try again." };
}
