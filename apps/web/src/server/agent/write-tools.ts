import "server-only";
import { tool } from "ai";
import { z } from "zod";
import type { ErpData } from "../../erp/lib/types";
import { editTxnPath } from "../../erp/lib/txn";
import { ValidationError } from "../erp/money";
import { ERP_OPERATIONS } from "./erp-operations";

/**
 * Write tools (CLAUDE.md §7.3 group B, Phase 10.5). Every one needs the user's approval
 * (`toolApproval: "user-approval"` on the agent, signed with TOOL_APPROVAL_SECRET), then runs one
 * normal engine action as the signed-in user, so roles, the approvals mode and every engine rule
 * apply exactly as in the screens. Owner-only tools also check the role up front where needed.
 */
type Body = Record<string, unknown>;
export type WriteContext = {
  books: ErpData;
  isOwner: boolean;
  workspaceBankImport?: boolean;
  /** Runs and audits one engine action using the approved tool call as its identity. */
  act: (body: Body, call: { id: string; name: string }) => Promise<Body>;
  /** Writes left in this run (Agent settings › max writes per run). */
  writesLeft: { n: number };
  onTool: (name: string, ok: boolean) => void;
};

export const WRITE_TOOL_NAMES = [
  "create_expense", "create_journal_entry", "create_bill", "categorise_bank_line", "match_bank_line",
  "create_bank_rule", "create_contact", "create_product", "set_exchange_rate", "run_recurring",
  "create_document", "update_contact", "update_product", "change_document_status", "change_period_status",
  "perform_erp_action",
] as const;

const DATE = z.iso.date();
const ID = z.string().trim().min(1).max(100);
const REASON = z.string().trim().min(1).max(200);
const DOCUMENT_TYPES = ["Invoice", "Sales quotation", "Sales order", "Receipt", "Customer credit", "Payment", "Order", "Transfer", "Bank deposit", "Cheque"] as const;
const documentInput = z.object({
  type: z.enum(DOCUMENT_TYPES).describe("Sales quotation = estimate; Receipt = receive payment; Payment = pay bill; Order = purchase order"),
  date: DATE,
  due: DATE.optional(),
  currency: z.enum(["PKR", "USD", "AED"]).default("PKR"),
  rate: z.string().regex(/^\d{1,6}(\.\d{1,6})?$/).optional(),
  amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
  description: z.string().trim().min(1).max(200),
  account: ID.optional().describe("Ledger account code"),
  bank: ID.optional().describe("Bank account code"),
  party: ID.optional().describe("Customer or supplier ID"),
  related: ID.optional().describe("Preceding transaction ID"),
  fulfilment: ID.optional().describe("Delivery or item receipt ID"),
  delayedSource: ID.optional().describe("Delayed charge ID for an invoice"),
  reference: z.string().max(120).optional(),
  evidence: z.string().max(200).optional(),
  memo: z.string().max(500).optional(),
});
const contactInput = z.object({ id: ID, name: z.string().trim().min(1).max(120), email: z.union([z.email(), z.literal("")]).optional() });
const productInput = z.object({
  id: ID, name: z.string().trim().min(1).max(120), sku: z.string().max(60).optional(),
  type: z.enum(["service", "non-stock", "stock"]),
  sales_price: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
  purchase_cost: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
  income_account: ID.optional(), expense_account: ID.optional(),
});
const documentStatus = z.object({ id: ID, next: z.enum(["Posted", "Reversed"]), reason: REASON });
const periodStatus = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), closed: z.boolean(), reason: REASON });
const AMOUNT = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Amount like 1250.00");
const units = (minor: number) => (minor / 100).toFixed(2);

function account(books: ErpData, ref: string, types?: string[]) {
  const r = ref.trim().toLowerCase();
  const pool = books.accounts.filter((a) => a.active && (!types || types.includes(a.type)));
  return pool.find((a) => a.id.toLowerCase() === r) ?? pool.find((a) => a.name.toLowerCase() === r) ?? pool.find((a) => a.name.toLowerCase().includes(r));
}
function party(books: ErpData, ref: string, type: "Customer" | "Supplier") {
  const r = ref.trim().toLowerCase();
  const pool = books.parties.filter((p) => p.active && p.type === type);
  return pool.find((p) => p.name.toLowerCase() === r) ?? pool.find((p) => p.name.toLowerCase().includes(r));
}
class ToolError extends Error {}
const need = <T,>(v: T | undefined, msg: string): T => {
  if (v === undefined) throw new ToolError(msg);
  return v;
};

export function writeTools(ctx: WriteContext) {
  const { books } = ctx;
  /** Common wrapper: limit, engine call, audit, and a plain result for the model. */
  const write = <I,>(name: string, run: (input: I, act: (body: Body) => Promise<Body>) => Promise<{ what: string; result: Body }>) => async (input: I, { toolCallId }: { toolCallId: string }) => {
    if (ctx.writesLeft.n <= 0) {
      ctx.onTool(name, false);
      return { error: "The limit of changes per answer is reached. Ask again to continue." };
    }
    ctx.writesLeft.n--;
    try {
      const { what, result } = await run(input, (body) => ctx.act(body, { id: toolCallId, name }));
      ctx.onTool(name, true);
      return { ok: true, done: what, ...result };
    } catch (e) {
      ctx.writesLeft.n++;
      ctx.onTool(name, false);
      // Engine rule messages (ValidationError) and our own checks are safe to show; anything else stays generic.
      return { error: e instanceof ToolError || e instanceof ValidationError ? e.message.slice(0, 300) : "The change could not be made." };
    }
  };
  const docResult = (r: Body, type: string) => {
    const id = String(r.document ?? "");
    const doc = books.documents.find((d) => d.id === id);
    return { document: id, path: id ? editTxnPath(type, id) : undefined, number: doc?.number };
  };
  const ownerOnly = () => {
    if (!ctx.isOwner) throw new ToolError("Only an owner can do this.");
  };

  const sheetImport = z.object({
    bank: ID.describe("ERP PKR bank account code"),
    rows: z.array(z.object({
      date: DATE, reference: z.string().trim().min(1).max(120),
      description: z.string().trim().max(300), amount: z.string().regex(/^-?\d{1,12}(\.\d{1,2})?$/),
    })).min(1).max(25),
  });
  const operationInput = z.object({
    operation: z.enum(Object.keys(ERP_OPERATIONS) as (keyof typeof ERP_OPERATIONS)[]),
    fields: z.string().max(32000).describe("JSON object containing the ERP form fields; include existing record IDs for changes and deletions. Money values are decimal strings in currency units."),
  });
  return {
    perform_erp_action: tool({
      description: "Perform an ERP operation through the normal forms and engine. Look up record IDs and use the specialised tools when they cover the request. For an edit, preserve fields the user did not ask to change. The exact fields are shown for approval. " +
        Object.entries(ERP_OPERATIONS).map(([action, description]) => `${action}: ${description}`).join("; "),
      inputSchema: operationInput,
      execute: write("perform_erp_action", async (input: z.output<typeof operationInput>, act) => {
        if (!Object.hasOwn(ERP_OPERATIONS, input.operation)) throw new ToolError("Unknown ERP operation");
        let fields: unknown;
        try { fields = JSON.parse(input.fields); } catch { throw new ToolError("Enter the ERP fields as a JSON object"); }
        if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new ToolError("Enter the ERP fields as a JSON object");
        if ("action" in fields || "operation" in fields) throw new ToolError("Put the operation name in the operation field only");
        if ("demoKey" in fields || (input.operation === "settings" && "approvals" in fields))
          throw new ToolError("Use ERP Settings for this change");
        if (input.operation === "period" || input.operation === "budget" || input.operation === "exchangeRate") ownerOnly();
        const result = await act({ ...fields, action: input.operation });
        const type = (fields as Body).type;
        return { what: ERP_OPERATIONS[input.operation], result: typeof type === "string" && result.document ? { ...result, ...docResult(result, type) } : result };
      }),
    }),
    ...(ctx.workspaceBankImport ? {
      import_workspace_bank_lines: tool({
        description: "Import up to 25 bank statement rows after reading their Google Sheet. The approval card previews each row. Existing auto-add bank rules may post entries.",
        inputSchema: sheetImport,
        execute: write("import_workspace_bank_lines", async (input: z.output<typeof sheetImport>, act) => {
          const result = await act({ action: "statement", ...input });
          return { what: `Imported ${result.imported} bank lines; ${result.autoAdded} auto-categorised`, result: { ...result, path: "/app/banking" } };
        }),
      }),
    } : {}),
    create_document: tool({
      description: "Create an invoice, estimate, sales order, customer payment, credit note, bill payment, purchase order, transfer, bank deposit, or cheque. Look up IDs and prerequisites before proposing the change. Requires approval.",
      inputSchema: documentInput,
      execute: write("create_document", async (input: z.output<typeof documentInput>, act) => {
        if (input.currency !== "PKR" && !input.rate) throw new ToolError("Enter the applicable exchange rate.");
        const workflow = ["Invoice", "Sales quotation", "Sales order", "Receipt", "Customer credit", "Payment", "Order"].includes(input.type);
        const result = await act({ ...input, action: "create", workflow, rate: input.rate ?? "1" });
        return { what: `Created ${input.type} for ${input.currency} ${input.amount}`, result: docResult(result, input.type) };
      }),
    }),

    update_contact: tool({
      description: "Update the name or email of an existing customer or supplier. Omit email to preserve it, or enter an empty string to clear it. Requires approval.",
      inputSchema: contactInput,
      execute: write("update_contact", async (input: z.output<typeof contactInput>, act) => {
        const contact = need(books.parties.find((entry) => entry.id === input.id), "Contact not found");
        await act({ action: "updateParty", ...input });
        return { what: `Updated ${contact.type.toLowerCase()} ${input.name}`, result: { path: contact.type === "Customer" ? "/app/customers" : "/app/suppliers" } };
      }),
    }),

    update_product: tool({
      description: "Update a product or service by ID. Supply its current values for fields you want to keep. Requires approval.",
      inputSchema: productInput,
      execute: write("update_product", async (input: z.output<typeof productInput>, act) => {
        await act({ action: "saveItem", ...input });
        return { what: `Updated product/service ${input.name}`, result: { path: "/app/productsandservices" } };
      }),
    }),

    change_document_status: tool({
      description: "Owner only: post an approved transaction or reverse a posted transaction by ID. A reason and approval are required.",
      inputSchema: documentStatus,
      execute: write("change_document_status", async (input: z.output<typeof documentStatus>, act) => {
        ownerOnly();
        const doc = need(books.documents.find((entry) => entry.id === input.id), "Transaction not found");
        await act({ action: "transition", ...input });
        return { what: `${input.next} ${doc.number}`, result: docResult({ document: doc.id }, doc.type) };
      }),
    }),

    change_period_status: tool({
      description: "Owner only: close or reopen an accounting month. A reason and approval are required.",
      inputSchema: periodStatus,
      execute: write("change_period_status", async (input: z.output<typeof periodStatus>, act) => {
        ownerOnly();
        await act({ action: "period", ...input });
        return { what: `${input.closed ? "Closed" : "Reopened"} ${input.month}`, result: { month: input.month } };
      }),
    }),

    create_expense: tool({
      description: "Record an expense paid from a bank account (posted, or a draft when the approval workflow is on). Requires the user's approval.",
      inputSchema: z.object({
        date: DATE, amount: AMOUNT, account: z.string().describe("Expense account code or name"), bank: z.string().describe("Bank account code or name"),
        payee: z.string().optional().describe("Supplier name"), description: z.string().min(1).max(200), memo: z.string().max(500).optional(), game: z.string().max(80).optional(),
      }),
      execute: write("create_expense", async (i: { date: string; amount: string; account: string; bank: string; payee?: string; description: string; memo?: string; game?: string }, act) => {
        const exp = need(account(books, i.account, ["Expense"]), `"${i.account}" is not an active expense account`);
        const bank = need(account(books, i.bank, ["Bank"]), `"${i.bank}" is not an active bank account`);
        const payee = i.payee ? need(party(books, i.payee, "Supplier"), `No active supplier matches "${i.payee}"`) : undefined;
        const r = await act({ action: "create", type: "Expense", date: i.date, currency: bank.currency ?? "PKR", rate: "1", amount: i.amount, account: exp.id, bank: bank.id, party: payee?.id ?? "", description: i.description, memo: i.memo ?? "", game: i.game ?? "" });
        return { what: `Created expense ${bank.currency ?? "PKR"} ${i.amount} (${exp.name}, ${bank.name})`, result: docResult(r, "Expense") };
      }),
    }),

    create_journal_entry: tool({
      description: "Record a PKR journal entry (posted, or a draft when the approval workflow is on). Debits must equal credits. Requires the user's approval.",
      inputSchema: z.object({
        date: DATE, description: z.string().min(1).max(200), memo: z.string().max(500).optional(),
        lines: z.array(z.object({ account: z.string(), debit: AMOUNT.optional(), credit: AMOUNT.optional(), memo: z.string().max(200).optional() })).min(2).max(20),
      }),
      execute: write("create_journal_entry", async (i: { date: string; description: string; memo?: string; lines: { account: string; debit?: string; credit?: string; memo?: string }[] }, act) => {
        const lines = i.lines.map((l) => {
          const a = need(account(books, l.account), `"${l.account}" is not an active account`);
          return { account: a.id, debit: l.debit ?? "0", credit: l.credit ?? "0", memo: l.memo ?? "" };
        });
        const total = lines.reduce((s, l) => s + Math.round(Number(l.debit) * 100), 0);
        const r = await act({ action: "create", type: "Journal", date: i.date, currency: "PKR", rate: "1", amount: units(total), description: i.description, memo: i.memo ?? "", lines });
        return { what: `Created journal entry PKR ${units(total)}: ${i.description}`, result: docResult(r, "Journal") };
      }),
    }),

    create_bill: tool({
      description: "Record a supplier bill without a purchase order (needs the supplier's invoice number and a reason). Requires the user's approval.",
      inputSchema: z.object({
        date: DATE, supplier: z.string(), reference: z.string().min(1).max(60).describe("The supplier's invoice number"), reason: z.string().min(1).max(200).describe("Why there is no purchase order"),
        terms: z.enum(["Net 15", "Net 30", "Net 60"]).optional(),
        lines: z.array(z.object({ description: z.string().min(1).max(200), amount: AMOUNT, account: z.string() })).min(1).max(20),
      }),
      execute: write("create_bill", async (i: { date: string; supplier: string; reference: string; reason: string; terms?: string; lines: { description: string; amount: string; account: string }[] }, act) => {
        const supplier = need(party(books, i.supplier, "Supplier"), `No active supplier matches "${i.supplier}"`);
        const documentLines = i.lines.map((l) => ({ item: null, description: l.description, quantity: "1", rate: l.amount, account: need(account(books, l.account, ["Expense"]), `"${l.account}" is not an active expense account`).id, game: "" }));
        const total = i.lines.reduce((s, l) => s + Math.round(Number(l.amount) * 100), 0);
        const r = await act({ action: "create", type: "Bill", date: i.date, currency: "PKR", rate: "1", party: supplier.id, reference: i.reference, reason: i.reason, terms: i.terms ?? "", documentLines, description: i.lines[0].description });
        return { what: `Created bill ${i.reference} from ${supplier.name}, PKR ${units(total)}`, result: docResult(r, "Bill") };
      }),
    }),

    categorise_bank_line: tool({
      description: "Categorise an imported bank line For review to an account (creates the bank entry; posted when the approval workflow is off). Requires the user's approval.",
      inputSchema: z.object({ reference: z.string().describe("The bank line's reference or id"), account: z.string(), description: z.string().max(200).optional() }),
      execute: write("categorise_bank_line", async (i: { reference: string; account: string; description?: string }, act) => {
        const matched = new Set(books.matches.map((m) => m.statement));
        const line = need(books.statements.find((s) => !matched.has(s.id) && (s.id === i.reference || s.reference.toLowerCase() === i.reference.trim().toLowerCase())), `No bank line For review matches "${i.reference}"`);
        const a = need(account(books, i.account), `"${i.account}" is not an active account`);
        const r = await act({ action: "bankCategorize", statement: line.id, account: a.id, description: i.description ?? "" });
        return { what: `Categorised bank line ${line.reference} (${units(line.amount)}) to ${a.name}`, result: { document: r.document, path: "/app/banking" } };
      }),
    }),

    match_bank_line: tool({
      description: "Match a bank line For review to an existing posted transaction with the same account and amount. Requires the user's approval.",
      inputSchema: z.object({ reference: z.string().describe("The bank line's reference or id"), transaction: z.string().describe("Transaction number, e.g. EXP-000012") }),
      execute: write("match_bank_line", async (i: { reference: string; transaction: string }, act) => {
        const matchedS = new Set(books.matches.map((m) => m.statement));
        const matchedL = new Set(books.matches.map((m) => m.ledger));
        const line = need(books.statements.find((s) => !matchedS.has(s.id) && (s.id === i.reference || s.reference.toLowerCase() === i.reference.trim().toLowerCase())), `No bank line For review matches "${i.reference}"`);
        const doc = need(books.documents.find((d) => d.number.toLowerCase() === i.transaction.trim().toLowerCase()), `No transaction numbered ${i.transaction}`);
        const ledger = need(books.ledger.find((l) => l.document === doc.id && l.account === line.bank && l.debit - l.credit === line.amount && !matchedL.has(l.id)), `${doc.number} has no unmatched line on that bank account for ${units(line.amount)}`);
        await act({ action: "match", statement: line.id, ledger: ledger.id });
        return { what: `Matched bank line ${line.reference} to ${doc.number}`, result: { path: "/app/banking" } };
      }),
    }),

    create_bank_rule: tool({
      description: "Create a bank rule that categorises imported bank lines whose description or reference matches some text. Requires the user's approval.",
      inputSchema: z.object({
        name: z.string().min(1).max(120), text: z.string().min(1).max(200), field: z.enum(["description", "reference", "either"]).default("description"),
        operator: z.enum(["contains", "equals", "starts"]).default("contains"), direction: z.enum(["any", "in", "out"]).default("any"),
        account: z.string(), auto: z.boolean().default(false).describe("true = categorise automatically on import; false = only suggest"),
      }),
      execute: write("create_bank_rule", async (i: { name: string; text: string; field: string; operator: string; direction: string; account: string; auto: boolean }, act) => {
        const a = need(account(books, i.account), `"${i.account}" is not an active account`);
        await act({ action: "saveBankRule", name: i.name, value: i.text, field: i.field, operator: i.operator, direction: i.direction, account: a.id, auto: i.auto, priority: 100 });
        return { what: `Created bank rule "${i.name}" → ${a.name}${i.auto ? " (auto-add)" : ""}`, result: { path: "/app/rules" } };
      }),
    }),

    create_contact: tool({
      description: "Add a customer or supplier. Requires the user's approval.",
      inputSchema: z.object({ type: z.enum(["Customer", "Supplier"]), name: z.string().min(1).max(120), email: z.email().optional() }),
      execute: write("create_contact", async (i: { type: "Customer" | "Supplier"; name: string; email?: string }, act) => {
        if (books.parties.some((p) => p.type === i.type && p.name.toLowerCase() === i.name.trim().toLowerCase())) throw new ToolError(`A ${i.type.toLowerCase()} named "${i.name}" already exists`);
        await act({ action: "party", type: i.type, name: i.name, email: i.email ?? "" });
        return { what: `Added ${i.type.toLowerCase()} ${i.name}`, result: { path: i.type === "Customer" ? "/app/customers" : "/app/suppliers" } };
      }),
    }),

    create_product: tool({
      description: "Add a product or service to the catalog. Prices in PKR. Requires the user's approval.",
      inputSchema: z.object({
        name: z.string().min(1).max(120), sku: z.string().max(60).optional(), type: z.enum(["service", "non-stock", "stock"]).default("service"),
        sales_price: AMOUNT.default("0"), purchase_cost: AMOUNT.default("0"), income_account: z.string().optional(), expense_account: z.string().optional(),
      }),
      execute: write("create_product", async (i: { name: string; sku?: string; type: string; sales_price: string; purchase_cost: string; income_account?: string; expense_account?: string }, act) => {
        const income = i.income_account ? need(account(books, i.income_account, ["Revenue"]), `"${i.income_account}" is not an active income account`).id : "";
        const expense = i.expense_account ? need(account(books, i.expense_account, ["Expense"]), `"${i.expense_account}" is not an active expense account`).id : "";
        await act({ action: "saveItem", name: i.name, sku: i.sku ?? "", type: i.type, sales_price: i.sales_price, purchase_cost: i.purchase_cost, income_account: income, expense_account: expense });
        return { what: `Added product/service ${i.name}`, result: { path: "/app/productsandservices" } };
      }),
    }),

    set_exchange_rate: tool({
      description: "Owner only: set the PKR rate for USD or AED on a date. Requires the user's approval.",
      inputSchema: z.object({ currency: z.enum(["USD", "AED"]), date: DATE, rate: z.string().regex(/^\d{1,6}(\.\d{1,6})?$/), reason: z.string().min(1).max(200) }),
      execute: write("set_exchange_rate", async (i: { currency: string; date: string; rate: string; reason: string }, act) => {
        ownerOnly();
        await act({ action: "exchangeRate", currency: i.currency, date: i.date, rate: i.rate, reason: i.reason });
        return { what: `Set ${i.currency} rate ${i.rate} PKR for ${i.date} (${i.reason})`, result: { path: "/app/settings/currencies" } };
      }),
    }),

    run_recurring: tool({
      description: "Owner only: create every scheduled recurring transaction that is due today. Requires the user's approval.",
      inputSchema: z.object({ reason: z.string().min(1).max(200) }),
      execute: write("run_recurring", async (i: { reason: string }, act) => {
        ownerOnly();
        const r = await act({ action: "runRecurring", reason: i.reason });
        return { what: `Ran due recurring transactions: ${r.created ?? 0} created, ${r.failed ?? 0} need attention (${i.reason})`, result: { created: r.created, failed: r.failed, path: "/app/recurring" } };
      }),
    }),
  };
}
