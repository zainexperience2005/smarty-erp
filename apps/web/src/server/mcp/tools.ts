import "server-only";
import { z } from "zod/v4";
import { getAuth } from "../auth";
import { companiesFor, type CompanyAccess } from "../companies";
import { getPool, runInCompany } from "../db";
import { readResource, runAction, toHttpError, type Resource } from "../erp/engine";
import { loadErpData } from "../assistant/data";
import { makeTools } from "../assistant/tools";
import { ERP_LOOKUPS, ERP_OPERATIONS } from "../agent/erp-operations";

/**
 * Tools of the Smarty ERP MCP connector. Reads are marked read-only; every change goes through the
 * engine's `runAction` as the connected user (same roles, rules and audit trail as the app) and is
 * marked as a write (create) or destructive (update / delete), so MCP clients ask the user to
 * approve each call.
 */

type User = { id: string; name: string; email: string };
type Annotations = { title?: string; readOnlyHint: boolean; destructiveHint: boolean; idempotentHint?: boolean; openWorldHint: boolean };
export type McpTool = { name: string; title: string; description: string; inputSchema: Record<string, unknown>; annotations: Annotations };
type Handler = (user: User, args: Record<string, unknown>) => Promise<string>;

const READ: Annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const CREATE: Annotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const CHANGE: Annotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

const DELETE_ACTIONS = [
  "deleteDocument",
  "deleteParty",
  "deleteBankRule",
  "deleteRecurring",
  "deleteAttachment",
  "unlinkAttachment",
  "deleteCustomReport",
  "deleteCashPlanItem",
  "reconcileDiscard",
  "reconcileUndo",
] as const;
const CREATE_ACTIONS = ["create", "party", "account", "createEmployee", "createProject", "recordTimeActivity", "recordStockAdjustment", "statement", "convertLead", "contractFromProposal", "useRecurring"] as const;
const ALL_ACTIONS = Object.keys(ERP_OPERATIONS) as (keyof typeof ERP_OPERATIONS)[];
const UPDATE_ACTIONS = ALL_ACTIONS.filter((a) => !(DELETE_ACTIONS as readonly string[]).includes(a) && !(CREATE_ACTIONS as readonly string[]).includes(a));

/**
 * Required / main params per action, shown to the model and checked before the engine runs, so a
 * wrong field name fails loudly instead of being ignored. Actions not listed are passed through.
 */
type Spec = { doc: string; required?: string[]; enums?: Record<string, readonly string[]>; aliases?: Record<string, string> };
const PARAMS: Record<string, Spec> = {
  party: { doc: "type ('Customer'|'Supplier', required), name (required), email, address", required: ["type", "name"], enums: { type: ["Customer", "Supplier"] }, aliases: { kind: "type" } },
  updateParty: { doc: "id (party id, required), name (required), email, address", required: ["id", "name"] },
  deleteParty: { doc: "id (party id, required); deactivates the contact (recoverable with restoreParty)", required: ["id"] },
  restoreParty: { doc: "id (party id, required)", required: ["id"] },
  create: {
    doc: "type (required: Invoice, Bill, Expense, Journal, Receipt, Payment, Transfer, Sales receipt, Cheque, Bank deposit, Sales quotation, Sales order, Delivery, Order, Customer credit, Supplier credit…), date (YYYY-MM-DD, required), party (party id), account (revenue/expense account id), bank (bank account id for money in/out), amount (major units, e.g. \"1500.00\"), currency ('PKR' default), rate ('1' for PKR), description, lines [{item, description, quantity, rate, account}], related (source document id, e.g. the invoice a Receipt pays)",
    required: ["type", "date"],
  },
  edit: { doc: "id and type (required) plus the complete updated form fields as for create", required: ["id", "type"] },
  transition: { doc: "id (document id, required), next (Submitted|Approved|Posted|Reversed|Cancelled, required), reason (required for Reversed/Cancelled)", required: ["id", "next"] },
  deleteDocument: { doc: "id (document id, required), reason", required: ["id"] },
  restoreDocument: { doc: "id (document id, required)", required: ["id"] },
  account: { doc: "id (new account code, required), name (required), type (Bank|Asset|Liability|Equity|Revenue|Expense, required), currency, creditCard", required: ["id", "name", "type"] },
  saveItem: { doc: "id (to update), name (required), sku, type (service|non-stock|stock), sales_price, purchase_cost, income_account, expense_account, active", required: ["name", "type"] },
  createProject: { doc: "name (required)", required: ["name"] },
  createEmployee: { doc: "name (required), email", required: ["name"] },
  exchangeRate: { doc: "currency (required), date (required), rate (PKR per unit, required)", required: ["currency", "date", "rate"] },
  saveLead: { doc: "id (to update), name (required), email, status (required), notes", required: ["name", "status"] },
};

const describe = (actions: readonly string[]) =>
  actions.map((a) => `${a}: ${ERP_OPERATIONS[a as keyof typeof ERP_OPERATIONS] ?? ""}${PARAMS[a] ? ` [params: ${PARAMS[a].doc}]` : ""}`).join("; ");

function checkParams(action: string, params: Record<string, unknown>) {
  const spec = PARAMS[action];
  if (!spec) return params;
  const out = { ...params };
  for (const [alias, real] of Object.entries(spec.aliases ?? {})) if (out[real] === undefined && out[alias] !== undefined) out[real] = out[alias];
  const missing = (spec.required ?? []).filter((k) => out[k] === undefined || out[k] === null || String(out[k]).trim() === "");
  if (missing.length) throw new Error(`${action} needs: ${missing.join(", ")}. Params: ${spec.doc}`);
  for (const [k, allowed] of Object.entries(spec.enums ?? {})) {
    const match = allowed.find((v) => v.toLowerCase() === String(out[k]).toLowerCase());
    if (!match) throw new Error(`${action}: ${k} must be one of ${allowed.join(", ")}`);
    out[k] = match;
  }
  return out;
}
const DATASETS = [...ERP_LOOKUPS, "core"] as const;

const companyProp = { company: { type: "string", description: "Company id or name (see list_companies). Defaults to the first company you can open." } };

async function resolveCompany(user: User, ref: unknown): Promise<CompanyAccess> {
  const list = await companiesFor(user.id);
  if (!list.length) throw new Error("You don't have access to any company in Smarty ERP");
  const r = String(ref ?? "").trim().toLowerCase();
  if (!r) return list[0];
  const c = list.find((x) => x.id === r || x.name.toLowerCase() === r) ?? list.find((x) => x.name.toLowerCase().includes(r));
  if (!c) throw new Error(`No company matching "${ref}" that you can open. Use list_companies.`);
  return c;
}

const inCompany = <T>(user: User, c: CompanyAccess, fn: () => Promise<T>) =>
  runInCompany({ schema: c.schema, companyId: c.id, companyName: c.name, userId: user.id, role: c.role }, fn);

function build(): { tools: McpTool[]; handlers: Map<string, Handler> } {
  const tools: McpTool[] = [];
  const handlers = new Map<string, Handler>();
  const add = (t: McpTool, h: Handler) => {
    tools.push(t);
    handlers.set(t.name, h);
  };

  add(
    {
      name: "list_companies",
      title: "List companies",
      description: "Companies in Smarty ERP you can open, with your role in each (CEO, Chartered Accountant, Admin or Member).",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { ...READ, title: "List companies" },
    },
    async (user) => JSON.stringify((await companiesFor(user.id)).map((c) => ({ id: c.id, name: c.name, role: c.role }))),
  );

  // The assistant's read tools (reports, transactions, balances, contacts), per company.
  const sample = makeTools({} as never, () => undefined).filter((t) => !t.name.startsWith("draft_"));
  for (const t of sample) {
    const params = t.parameters as { properties?: Record<string, unknown>; required?: string[] };
    add(
      {
        name: t.name,
        title: t.name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
        description: t.description,
        inputSchema: { type: "object", properties: { ...companyProp, ...(params.properties ?? {}) }, required: params.required ?? [] },
        annotations: { ...READ, title: t.name.replace(/_/g, " ") },
      },
      async (user, args) => {
        const c = await resolveCompany(user, args.company);
        return inCompany(user, c, async () => {
          const S = await loadErpData(user);
          const tool = makeTools(S, () => undefined).find((x) => x.name === t.name)!;
          const { company: _company, ...rest } = args;
          void _company;
          return tool.run(rest);
        });
      },
    );
  }

  add(
    {
      name: "read_records",
      title: "Read records",
      description:
        "Read raw ERP records of one dataset in a company: " +
        DATASETS.join(", ") +
        ". 'core' returns the company settings, chart of accounts and customers/suppliers. Money is in minor units (paisa / cents). Use search to filter by text.",
      inputSchema: {
        type: "object",
        properties: {
          ...companyProp,
          dataset: { type: "string", enum: [...DATASETS] },
          search: { type: "string", description: "Only records whose JSON contains this text (case-insensitive)" },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
          offset: { type: "integer", minimum: 0, default: 0 },
        },
        required: ["dataset"],
        additionalProperties: false,
      },
      annotations: { ...READ, title: "Read records" },
    },
    async (user, args) => {
      const dataset = z.enum(DATASETS).parse(args.dataset) as Resource;
      const limit = Math.min(200, Math.max(1, Number(args.limit ?? 50)));
      const offset = Math.max(0, Number(args.offset ?? 0));
      const c = await resolveCompany(user, args.company);
      return inCompany(user, c, async () => {
        const data = await readResource(dataset, user);
        if (!Array.isArray(data)) return JSON.stringify({ company: c.name, ...(data as object) });
        const q = String(args.search ?? "").toLowerCase();
        const rows = q ? data.filter((r) => JSON.stringify(r).toLowerCase().includes(q)) : data;
        return JSON.stringify({ company: c.name, total: rows.length, offset, rows: rows.slice(offset, offset + limit) });
      });
    },
  );

  const writeTool = (name: string, title: string, actions: readonly string[], annotations: Annotations, lead: string) =>
    add(
      {
        name,
        title,
        description: `${lead} Runs as you, with your role's permissions and the ERP's validation, and is recorded in the audit log. Pass the action and its fields in params (the same fields the ERP's forms send; money in major units such as "1500.00", dates YYYY-MM-DD). Actions: ${describe(actions)}.`,
        inputSchema: {
          type: "object",
          properties: {
            ...companyProp,
            action: { type: "string", enum: [...actions] },
            params: { type: "object", description: "Fields for the action", additionalProperties: true },
          },
          required: ["action", "params"],
          additionalProperties: false,
        },
        annotations: { ...annotations, title },
      },
      async (user, args) => {
        const action = String(args.action ?? "");
        if (!actions.includes(action)) throw new Error(`Unknown action for ${name}: ${action}`);
        const c = await resolveCompany(user, args.company);
        const raw = (args.params && typeof args.params === "object" ? args.params : {}) as Record<string, unknown>;
        const params = checkParams(action, raw);
        return inCompany(user, c, async () => {
          const result = await runAction(user.id, { ...params, action });
          // The engine does not return the new contact's id: look it up so the caller can update or delete it.
          if (action === "party") {
            const { rows } = await getPool().query<{ id: string }>("SELECT id FROM parties WHERE name=$1 AND type=$2 ORDER BY ctid DESC LIMIT 1", [String(params.name).trim(), params.type]);
            return JSON.stringify({ company: c.name, ok: true, party: rows[0]?.id ?? null, type: params.type, name: params.name });
          }
          return JSON.stringify({ company: c.name, ok: true, result });
        });
      },
    );

  writeTool("create_records", "Create records", CREATE_ACTIONS, CREATE, "Create ERP records: transactions (invoices, bills, expenses, journal entries, payments…), customers, suppliers, accounts, employees, projects and more.");
  writeTool("update_records", "Update records", UPDATE_ACTIONS, CHANGE, "Change ERP records: edit or post / approve / void transactions, update contacts, products, rules, settings, reconciliations and more.");
  writeTool("delete_records", "Delete records", DELETE_ACTIONS, CHANGE, "Delete or undo ERP records: transactions, contacts, rules, templates, attachments, reports, reconciliations.");
  return { tools, handlers };
}

let cache: ReturnType<typeof build> | null = null;
const registry = () => (cache ??= build());
export const listTools = () => registry().tools;

export async function callTool(userId: string, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const handler = registry().handlers.get(name);
  if (!handler) return { text: `Unknown tool: ${name}`, isError: true };
  const ctx = await getAuth().$context;
  const u = (await ctx.internalAdapter.findUserById(userId)) as { id: string; name: string; email: string } | null;
  if (!u) return { text: "Your Smarty ERP access was removed.", isError: true };
  try {
    return { text: await handler({ id: u.id, name: u.name, email: u.email }, args ?? {}), isError: false };
  } catch (error) {
    const e = error instanceof z.ZodError ? { error: error.issues.map((i) => i.message).join("; ") } : error instanceof Error && !("status" in error) && !("code" in error) ? { error: error.message } : toHttpError(error);
    return { text: e.error, isError: true };
  }
}
