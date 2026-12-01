import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type pg from "pg";
import { freshDatabase } from "./helpers";
import { readResource, recordAttachment, removeAttachment, requireOwner, runAction } from "@/server/erp/engine";
import { forecastEvents, type PlanItem } from "@/erp/lib/cash-forecast";
import { getPreferences, savePreferences } from "@/server/preferences";

const OWNER = { id: "owner-1", name: "Umar Liaqat", email: "owner@example.com" };
let pool: pg.Pool;
const act = (body: Record<string, unknown>, user = OWNER.id) => runAction(user, body);
const read = (r: Parameters<typeof readResource>[0]) => readResource(r, OWNER) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const today = "2026-11-15";
const docByNumber = async (n: string) => (await pool.query("SELECT * FROM documents WHERE number=$1", [n])).rows[0];
const docById = async (id: string) => (await pool.query("SELECT * FROM documents WHERE id=$1", [id])).rows[0];
async function advance(id: string, ...steps: string[]) {
  for (const next of steps) await act({ action: "transition", id, next, reason: "test approval" });
}
async function trialBalance() {
  return (await pool.query("SELECT COALESCE(SUM(debit-credit),0) AS d FROM ledger")).rows[0].d;
}

beforeAll(async () => {
  pool = await freshDatabase();
  // Same as `npm run db:setup`: the owner claims the installation (default chart of accounts).
  await requireOwner(OWNER.id);
});
afterAll(async () => {
  await pool.end();
});

describe("Smarty ERP engine", () => {
  it("records a stock adjustment only for an owner and an active stock item", async () => {
    const { item } = await act({ action: "saveItem", name: "Stock adjustment fixture", type: "stock" });
    const values = { action: "recordStockAdjustment", item, date: today, quantity: "-1.25", reason: "Cycle count" };
    await expect(act(values, "member-1")).rejects.toThrow("Only an owner");
    await expect(act({ ...values, quantity: "-0.000000" })).rejects.toThrow("non-zero");
    const { adjustment } = await act(values);
    expect(await read("stockAdjustments")).toContainEqual(expect.objectContaining({ id: adjustment, item, quantity: "-1.25" }));
    await pool.query("DELETE FROM stock_adjustments WHERE id=$1", [adjustment]);
    await pool.query("DELETE FROM items WHERE id=$1", [item]);
  });

  it("stores mileage exactly and restricts other members' personal trips", async () => {
    const values = { action: "saveMileageTrip", date: today, origin: "Office", destination: "Studio", purpose: "Test trip", category: "personal", kilometres: "12.345" };
    const { trip } = await act(values, "member-1");
    expect(await read("mileage")).toContainEqual(expect.objectContaining({ id: trip, metres: 12345 }));
    expect(await readResource("mileage", { id: "member-2", name: "Member", email: "member@example.test" })).toEqual([]);
    await expect(act({ ...values, id: trip }, "member-2")).rejects.toThrow("creator or an owner");
    await expect(act({ ...values, kilometres: "0" }, "member-1")).rejects.toThrow("positive distance");
  });

  it("restricts employee creation to owners and validates recorded time", async () => {
    await expect(act({ action: "createEmployee", name: "Team Test" }, "member-1")).rejects.toThrow("Only an owner");
    const { employee } = await act({ action: "createEmployee", name: "Team Test" });
    await expect(act({ action: "recordTimeActivity", employee, date: "2026-11-31", minutes: 90 })).rejects.toThrow("valid date");
    await expect(act({ action: "recordTimeActivity", employee, date: today, minutes: 1441 })).rejects.toThrow("1440");
    const { timeActivity } = await act({ action: "recordTimeActivity", employee, date: today, minutes: 90 }, "member-1");
    expect(await read("timeActivities")).toContainEqual({ id: timeActivity, employee, date: today, minutes: 90, description: "" });
  });

  it("creates and lists projects while rejecting duplicate names", async () => {
    await expect(act({ action: "createProject", name: "  Project catalog test  " })).resolves.toEqual({ ok: true, project: "Project catalog test" });
    await expect(act({ action: "createProject", name: "project catalog test" })).rejects.toThrow("already exists");
    expect(await read("projects")).toContainEqual({ name: "Project catalog test" });
  });

  it("applies an approved change and its audit entry once under concurrent retries", async () => {
    const audit = { id: "agent-test-contact", actorName: OWNER.name, tool: "create_contact" };
    const body = { action: "party", name: "Concurrent approval supplier", type: "Supplier" };
    await expect(runAction(OWNER.id, { ...body, name: "" }, audit)).rejects.toThrow("Name required");
    const outcomes = await Promise.allSettled([runAction(OWNER.id, body, audit), runAction(OWNER.id, body, audit)]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    const entries = await pool.query("SELECT actor,action,detail FROM audit WHERE id=$1", [audit.id]);
    expect(entries.rows).toEqual([{ actor: OWNER.id, action: `Smarty AI for ${OWNER.name}`, detail: "create_contact" }]);
    expect((await pool.query("SELECT id FROM parties WHERE name=$1", [body.name])).rowCount).toBe(1);
    // This fixture is independent of the other engine scenarios.
    await pool.query("DELETE FROM parties WHERE name=$1", [body.name]);
  });

  it("keeps personal tasks separate per user and preserves preferences through concurrent edits", async () => {
    await Promise.all([
      savePreferences(OWNER.id, { favouriteReports: ["trial-balance"] }),
      savePreferences(OWNER.id, { taskAction: { type: "setup", id: "company", completed: true } }),
      savePreferences(OWNER.id, { taskAction: { type: "add", title: "Review invoices", due: "2026-12-12" } }),
    ]);
    const saved = await getPreferences(OWNER.id);
    expect(saved).toMatchObject({ favouriteReports: ["trial-balance"], completedSetup: ["company"], personalTasks: [{ title: "Review invoices", completed: false }] });
    const id = saved.personalTasks[0].id;
    await savePreferences(OWNER.id, { taskAction: { type: "complete", id, completed: true } });
    expect((await getPreferences(OWNER.id)).personalTasks[0].completed).toBe(true);
    expect((await getPreferences("member-1")).personalTasks).toEqual([]);
    await expect(savePreferences(OWNER.id, { taskAction: { type: "add", title: "Bad date", due: "2026-02-30" } })).rejects.toThrow();
    await savePreferences(OWNER.id, { taskAction: { type: "remove", id } });
    expect((await getPreferences(OWNER.id)).personalTasks).toEqual([]);
  });

  it("bootstraps the owner and default chart of accounts", async () => {
    const core = await read("core");
    expect(core.config.owner).toBe(OWNER.id);
    expect(core.accounts.map((a: { id: string }) => a.id)).toEqual(["1000", "1010", "1020", "1100", "2000", "3000", "4000", "5000", "5100", "5200"]);
    // Team members (domain checked at the API layer) can work, but owner-only steps stay locked.
    const member = (await readResource("core", { id: "member-1", name: "Team Member", email: "member@gamivision.com" })) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(member.currentUser.isOwner).toBe(false);
    await expect(runAction("member-1", { action: "export" })).resolves.toEqual({ ok: true });
    await expect(runAction("member-1", { action: "deleteDocument", id: "missing" })).rejects.toThrow("Only the owner can delete entries");
  });

  it("creates, edits and deactivates catalog items without posting to the ledger", async () => {
    const fields = {
      action: "saveItem", name: "  Art direction  ", sku: "  ART-01 ", type: "service",
      sales_price: "1250.50", purchase_cost: "250.05", income_account: "4000", expense_account: "5000",
    };
    const { item } = await act(fields, "member-1");
    expect(await read("items")).toEqual([{
      id: item, name: "Art direction", sku: "ART-01", type: "service", sales_price: 125050,
      purchase_cost: 25005, income_account: "4000", expense_account: "5000", active: true,
    }]);
    await expect(act({ ...fields, id: item, income_account: "5000" })).rejects.toThrow("Choose an active income account");
    await expect(act({ ...fields, expense_account: "4000" })).rejects.toThrow("Choose an active expense account");
    await expect(act({ ...fields, sales_price: "1.001" })).rejects.toThrow("at most two decimals");
    await expect(act({ ...fields, type: "unknown" })).rejects.toThrow("Invalid item type");
    await expect(act({ ...fields, id: "missing" })).rejects.toThrow("Item not found");

    await act({ ...fields, id: item, name: "Art package", type: "non-stock", active: false });
    expect(await read("items")).toEqual([expect.objectContaining({ id: item, name: "Art package", type: "non-stock", active: false })]);
    await act({ action: "saveItem", name: "Controller", type: "stock" });
    expect(await read("items")).toContainEqual(expect.objectContaining({ name: "Controller", sales_price: 0, purchase_cost: 0, active: true }));
    expect(await read("ledger")).toEqual([]);
    expect(await read("audit")).toContainEqual(expect.objectContaining({ action: "Updated item", record: item }));
  });

  it("posts on save when the approval workflow is off (the default)", async () => {
    const before = Number(await trialBalance());
    const jv = await act({ action: "create", type: "Journal", currency: "PKR", rate: "1", amount: "0", date: today, description: "Direct JV", lines: [{ account: "5100", debit: "12", credit: "0" }, { account: "3000", debit: "0", credit: "12" }] });
    expect((await docById(jv.document)).status).toBe("Posted");
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM ledger WHERE document=$1", [jv.document])).rows[0].n).toBe(2);
    expect(Number(await trialBalance())).toBe(before);
    // A failing check rolls the whole save back: nothing is left behind as a draft.
    await act({ action: "period", month: "2026-09", closed: true, reason: "locked" });
    await expect(act({ action: "create", type: "Journal", currency: "PKR", rate: "1", amount: "0", date: "2026-09-10", description: "Closed", lines: [{ account: "5100", debit: "5", credit: "0" }, { account: "3000", debit: "0", credit: "5" }] })).rejects.toThrow("Accounting period is closed");
    expect((await pool.query("SELECT COUNT(*)::int AS n FROM documents WHERE data->>'description'='Closed'")).rows[0].n).toBe(0);
    await act({ action: "period", month: "2026-09", closed: false, reason: "unlock" });
    // The remaining tests exercise the full Submit → Approve → Post workflow.
    await act({ action: "settings", approvals: true });
    expect((await read("core")).config.approvals).toBe(true);
  });

  let supplier = "";
  let customer = "";
  it("derives line totals, splits FX posting by account and keeps single-amount documents compatible", async () => {
    const lines = [
      { description: "Art", quantity: "0.5", rate: "0.02", account: "5000", game: "Game A" },
      { description: "Fees", quantity: "1", rate: "0.01", account: "5100", game: "Game B" },
    ];
    const body = { action: "create", type: "Expense", date: today, currency: "USD", bank: "1010", rate: "1.5" };
    await expect(act({ ...body, documentLines: [{ ...lines[0], account: "4000" }] })).rejects.toThrow("active expense account");
    const { document } = await act({ ...body, amount: "999.00", documentLines: lines });
    expect(await docById(document)).toMatchObject({ amount: 2, base: 3, status: "Draft" });
    await expect(act({ ...body, action: "edit", id: document, account: "5000", amount: "1" })).rejects.toThrow("Include the existing document lines");
    await advance(document, "Submitted", "Approved", "Posted");
    expect(await read("documents")).toContainEqual(expect.objectContaining({
      id: document,
      document_lines: [expect.objectContaining({ position: 1, rate: 2, amount: 1 }), expect.objectContaining({ position: 2, amount: 1 })],
    }));
    const ledger = async (id: string) => (await pool.query(
      "SELECT account,debit,credit,game FROM ledger WHERE document=$1 ORDER BY id", [id],
    )).rows;
    expect(await ledger(document)).toEqual([
      { account: "5000", debit: 2, credit: 0, game: "Game A" },
      { account: "5100", debit: 1, credit: 0, game: "Game B" },
      { account: "1010", debit: 0, credit: 3, game: null },
    ]);

    const legacy = await act({ ...body, amount: "10", account: "5000", game: "Legacy" });
    await advance(legacy.document, "Submitted", "Approved", "Posted");
    expect(await docById(legacy.document)).toMatchObject({ amount: 1000, base: 1500, status: "Posted" });
    expect(await ledger(legacy.document)).toEqual([
      { account: "5000", debit: 1500, credit: 0, game: "Legacy" },
      { account: "1010", debit: 0, credit: 1500, game: "Legacy" },
    ]);
  });

  it("assigns consecutive numbers per type and preserves document details on edit", async () => {
    await act({ action: "settings", approvals: true });
    await act({ action: "party", type: "Customer", name: "Net terms customer" });
    const { id: party } = (await read("core")).parties.find((p: { name: string }) => p.name === "Net terms customer");
    const body = { action: "create", type: "Invoice", party, currency: "PKR", account: "4000", date: "2026-12-20", amount: "10" };
    await expect(act({ ...body, terms: "Net 90" })).rejects.toThrow("valid payment terms");
    const [first, second] = await Promise.all([
      act({ ...body, terms: "Net 15", due: "2026-12-20", memo: " Internal note ", customerMessage: " Thank you " }),
      act({ ...body, terms: "Net 60" }),
    ]);
    const docs = await Promise.all([docById(first.document), docById(second.document)]);
    expect(docs.map((doc) => doc.number).sort()).toEqual(["INV-000001", "INV-000002"]);
    expect(docs[0].data).toMatchObject({ terms: "Net 15", due: "2027-01-04", memo: "Internal note", customerMessage: "Thank you" });
    expect(docs[1].data).toMatchObject({ terms: "Net 60", due: "2027-02-18" });

    await act({ ...body, action: "edit", id: first.document, date: "2027-01-01", terms: "Net 30" });
    expect(await docById(first.document)).toMatchObject({
      number: docs[0].number,
      data: { terms: "Net 30", due: "2027-01-31", memo: "Internal note", customerMessage: "Thank you" },
    });
    await act({ ...body, action: "edit", id: first.document, terms: "", due: "2027-01-08", customerMessage: "" });
    const edited = await docById(first.document);
    expect(edited.data).toMatchObject({ due: "2027-01-08", customerMessage: "" });
    expect(edited.data.terms).toBeUndefined();

    const transfer = await act({ action: "create", type: "Journal", currency: "PKR", date: today, description: "Number sequence",
      lines: [{ account: "5000", debit: "1" }, { account: "3000", credit: "1" }],
    });
    expect((await docById(transfer.document)).number).toMatch(/^JV-\d{6}$/);
  });

  it("posts sales receipts, refunds and bank or card transactions, and applies delayed entries once", async () => {
    await act({ action: "party", type: "Customer", name: "Direct sales customer" });
    const party = (await read("core")).parties.find((p: { name: string }) => p.name === "Direct sales customer").id;
    await act({ action: "account", id: "2100", name: "Card test", type: "Liability", currency: "PKR", creditCard: true });
    const body = { action: "create", date: today, currency: "PKR", rate: "1", bank: "1000", amount: "13.87" };
    const create = (type: string, fields: Record<string, unknown>) => act({ ...body, type, ...fields });
    const ledger = async (id: string) => (await pool.query("SELECT account,debit,credit FROM ledger WHERE document=$1 ORDER BY id", [id])).rows;
    await act({ action: "settings", approvals: false });
    try {
      const sale = await create("Sales receipt", { party, account: "4000" });
      expect(await ledger(sale.document)).toEqual([{ account: "1000", debit: 1387, credit: 0 }, { account: "4000", debit: 0, credit: 1387 }]);
      const refund = await create("Refund receipt", { party, account: "4000", related: sale.document, amount: "4" });
      expect(await ledger(refund.document)).toEqual([{ account: "4000", debit: 400, credit: 0 }, { account: "1000", debit: 0, credit: 400 }]);
      await expect(create("Refund receipt", { party, account: "4000", related: sale.document })).rejects.toThrow("remaining sales receipt");
      await expect(act({ action: "transition", id: sale.document, next: "Reversed", date: today, reason: "Correction" })).rejects.toThrow("Reverse posted refunds");

      const charge = await create("Delayed charge", { party, account: "4000" });
      expect((await docById(charge.document)).status).toBe("Approved");
      expect(await ledger(charge.document)).toEqual([]);
      const invoiceFields = { party, account: "4000", workflow: true, related: charge.document, delayedSource: charge.document };
      const invoice = await create("Invoice", invoiceFields);
      await expect(create("Invoice", invoiceFields)).rejects.toThrow("already in use");
      const credit = await create("Delayed credit", { party, account: "4000", amount: "3" });
      expect(await ledger(credit.document)).toEqual([]);
      const creditNote = await create("Customer credit", { party, account: "4000", amount: "3", related: invoice.document, delayedSource: credit.document, workflow: true });
      expect(await ledger(creditNote.document)).toEqual([{ account: "4000", debit: 300, credit: 0 }, { account: "1100", debit: 0, credit: 300 }]);

      for (const [type, fields, debit, creditAccount] of [
        ["Cheque", { account: "5000", reference: "CH-001" }, "5000", "1000"],
        ["Credit card credit", { account: "5000", bank: "2100" }, "2100", "5000"],
        ["Pay down credit card", { account: "2100" }, "2100", "1000"],
        ["Bank deposit", { account: "3000" }, "1000", "3000"],
      ] as const) {
        const saved = await create(type, fields);
        expect(await ledger(saved.document)).toEqual([{ account: debit, debit: 1387, credit: 0 }, { account: creditAccount, debit: 0, credit: 1387 }]);
      }
      await expect(create("Credit card credit", { account: "5000", bank: "2000" })).rejects.toThrow("payment or deposit account");
      expect(await trialBalance()).toBe(0);
    } finally {
      await act({ action: "settings", approvals: true });
    }
  });

  it("saves invoice styles for owners and rejects invalid colours and logos", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    await act({ action: "invoiceStyle", accent: "#123abc", showLogo: true, logo: png });
    expect((await read("core")).config.invoiceStyle).toEqual({ accent: "#123abc", showLogo: true, logo: png });
    await act({ action: "invoiceStyle", accent: "#ff4800", showLogo: false });
    expect((await read("core")).config.invoiceStyle).toEqual({ accent: "#ff4800", showLogo: false });
    await expect(runAction("member-1", { action: "invoiceStyle", accent: "#ff4800", showLogo: true })).rejects.toThrow("Only an owner");
    await expect(act({ action: "invoiceStyle", accent: "orange", showLogo: true })).rejects.toThrow("valid invoice colour");
    await expect(act({ action: "invoiceStyle", accent: "#ff4800", showLogo: "yes" })).rejects.toThrow("valid invoice colour");
    await expect(act({ action: "invoiceStyle", accent: "#ff4800", showLogo: true, logo: "data:image/svg+xml;base64,PHN2Zz4=" })).rejects.toThrow("PNG logo");
    // A real PNG that is larger than the 360 × 120 logo box.
    const big = "data:image/png;base64," + fs.readFileSync(path.resolve(__dirname, "../public/brand/smarty-mark-256.png")).toString("base64");
    await expect(act({ action: "invoiceStyle", accent: "#ff4800", showLogo: true, logo: big })).rejects.toThrow("valid logo image");
  });

  it("creates customers and suppliers", async () => {
    await act({ action: "party", name: "Pixel Studio", type: "Supplier", email: "s@x.test" });
    await act({ action: "party", name: "Arcade Pub", type: "Customer" });
    const core = await read("core");
    supplier = core.parties.find((p: { name: string }) => p.name === "Pixel Studio").id;
    customer = core.parties.find((p: { name: string }) => p.name === "Arcade Pub").id;
    await expect(act({ action: "party", name: "  " })).rejects.toThrow("Name required");
  });

  it("runs the 1000 invoice / 700 receipt example and leaves 300 outstanding", async () => {
    const quote = await act({ action: "create", type: "Sales quotation", workflow: true, party: customer, currency: "PKR", rate: "1", amount: "1000", date: today, account: "4000", description: "Q" });
    await advance(quote.document, "Submitted", "Approved");
    const order = await act({ action: "create", type: "Sales order", workflow: true, party: customer, currency: "PKR", rate: "1", amount: "1000", date: today, related: quote.document, account: "4000", description: "SO" });
    await advance(order.document, "Submitted", "Approved");
    const delivery = await act({ action: "create", type: "Delivery", workflow: true, party: customer, currency: "PKR", rate: "1", amount: "1000", date: today, related: order.document, account: "4000", description: "D" });
    await advance(delivery.document, "Submitted", "Approved");
    const invoice = await act({ action: "create", type: "Invoice", workflow: true, party: customer, currency: "PKR", rate: "1", amount: "1000", date: today, related: order.document, fulfilment: delivery.document, account: "4000", description: "Inv" });
    await advance(invoice.document, "Submitted", "Approved", "Posted");
    await expect(act({ action: "create", type: "Receipt", party: customer, currency: "PKR", rate: "1", amount: "700", date: today, related: invoice.document, bank: "1000", description: "R" })).rejects.toThrow("Record execution reference");
    const receipt = await act({ action: "create", type: "Receipt", party: customer, currency: "PKR", rate: "1", amount: "700", date: today, related: invoice.document, bank: "1000", evidence: "BANK-REF", description: "R" });
    await advance(receipt.document, "Submitted", "Approved", "Posted");
    const alloc = (await pool.query("SELECT SUM(amount) s FROM allocations WHERE target=$1", [invoice.document])).rows[0].s;
    expect(100000 - alloc).toBe(30000);
    // Over-allocation is blocked.
    const over = await act({ action: "create", type: "Receipt", party: customer, currency: "PKR", rate: "1", amount: "400", date: today, related: invoice.document, bank: "1000", evidence: "X", description: "R2" });
    await advance(over.document, "Submitted", "Approved");
    await expect(advance(over.document, "Posted")).rejects.toThrow("Allocation exceeds outstanding balance");
    expect((await docById(over.document)).status).toBe("Approved"); // rolled back atomically
    expect(await trialBalance()).toBe(0);
  });

  it("enforces initiator/owner workflow and immutability", async () => {
    const exp = await act({ action: "create", type: "Expense", currency: "PKR", rate: "1", amount: "250.50", date: today, account: "5000", bank: "1000", description: "Snacks" });
    await expect(advance(exp.document, "Approved")).rejects.toThrow("Invalid state transition");
    await advance(exp.document, "Submitted", "Approved", "Posted");
    await advance(exp.document, "Posted"); // idempotent retry
    expect((await pool.query("SELECT COUNT(*) c FROM ledger WHERE document=$1", [exp.document])).rows[0].c).toBe(2);
    await expect(act({ action: "edit", id: exp.document, type: "Expense", currency: "PKR", amount: "1", date: today, account: "5000", bank: "1000", description: "x" })).rejects.toThrow("cannot be edited");
    await expect(act({ action: "deleteDocument", id: exp.document })).rejects.toThrow("Posted entries cannot be deleted");
    await expect(pool.query("UPDATE ledger SET debit=1 WHERE document=$1", [exp.document])).rejects.toThrow("cannot be changed");
    await expect(pool.query("DELETE FROM audit")).rejects.toThrow("append-only");
    await act({ action: "transition", id: exp.document, next: "Reversed", reason: "duplicate", date: today });
    expect((await docById(exp.document)).status).toBe("Reversed");
    expect(await trialBalance()).toBe(0);
  });

  it("validates journals, period locks and edits", async () => {
    await expect(act({ action: "create", type: "Journal", currency: "PKR", amount: "1", date: today, description: "bad", lines: [{ account: "5000", debit: "10", credit: "0" }, { account: "1000", debit: "0", credit: "5" }] })).rejects.toThrow("must balance");
    await expect(act({ action: "create", type: "Journal", currency: "USD", amount: "1", date: today, description: "x", lines: [] })).rejects.toThrow("Manual journals must use PKR");
    const jv = await act({ action: "create", type: "Journal", currency: "PKR", rate: "1", amount: "0", date: "2026-10-05", description: "Accrual", lines: [{ account: "5000", debit: "99.99", credit: "0", memo: "a" }, { account: "3000", debit: "0", credit: "99.99" }] });
    expect((await docById(jv.document)).amount).toBe(9999);
    await act({ action: "edit", id: jv.document, type: "Journal", currency: "PKR", amount: "0", date: "2026-10-05", description: "Accrual edited", lines: [{ account: "5000", debit: "50", credit: "0" }, { account: "3000", debit: "0", credit: "50" }] });
    expect((await docById(jv.document)).amount).toBe(5000);
    await advance(jv.document, "Submitted", "Approved");
    await act({ action: "period", month: "2026-10", closed: true, reason: "month end" });
    await expect(advance(jv.document, "Posted")).rejects.toThrow("Accounting period is closed");
    await act({ action: "period", month: "2026-10", closed: false, reason: "reopen" });
    await advance(jv.document, "Posted");
  });

  it("runs the purchase cycle with FX rates, duplicate invoice and order ceilings", async () => {
    await act({ action: "exchangeRate", currency: "USD", date: "2026-11-01", rate: "278.5" });
    const base = { party: supplier, purchaseMinimal: true, workflow: true, currency: "USD", date: today, description: "Art" };
    const q = await act({ action: "create", type: "Supplier quotation", amount: "100", ...base });
    await advance(q.document, "Submitted", "Approved");
    const o = await act({ action: "create", type: "Order", amount: "100", related: q.document, ...base });
    await advance(o.document, "Submitted", "Approved");
    const g = await act({ action: "create", type: "Acceptance", amount: "100", related: o.document, ...base });
    await advance(g.document, "Submitted", "Approved");
    await expect(act({ action: "create", type: "Bill", amount: "120", related: o.document, fulfilment: g.document, account: "5000", reference: "INV-1", ...base })).rejects.toThrow("Amount exceeds the approved source");
    const bill = await act({ action: "create", type: "Bill", amount: "100", related: o.document, fulfilment: g.document, account: "5000", reference: "INV-1", ...base });
    expect((await docById(bill.document)).base).toBe(2785000);
    await expect(act({ action: "create", type: "Bill", amount: "1", related: o.document, fulfilment: g.document, account: "5000", reference: "inv-1 ", ...base })).rejects.toThrow("Duplicate record");
    await advance(bill.document, "Submitted", "Approved", "Posted");
    const pay = await act({ action: "create", type: "Payment", amount: "40", related: bill.document, bank: "1010", evidence: "SWIFT-1", ...base });
    await advance(pay.document, "Submitted", "Approved", "Posted");
    expect(await trialBalance()).toBe(0);
  });

  it("imports, categorizes and matches bank rows", async () => {
    await act({ action: "statement", bank: "1000", rows: [{ date: today, reference: "S-1", amount: "-250.50", description: "snacks" }, { date: today, reference: "S-2", amount: "5000", description: "capital" }] });
    await expect(act({ action: "statement", bank: "1000", rows: [{ date: today, reference: "S-1", amount: "-250.50" }] })).rejects.toThrow("Duplicate record");
    const statements = await read("statements");
    const s2 = statements.find((s: { reference: string }) => s.reference === "S-2");
    const cat = await act({ action: "bankCategorize", statement: s2.id, account: "3000", description: "Owner capital" });
    await advance(cat.document, "Submitted", "Approved", "Posted");
    expect((await read("matches")).some((m: { statement: string }) => m.statement === s2.id)).toBe(true);
    const s1 = statements.find((s: { reference: string }) => s.reference === "S-1");
    const exp = await act({ action: "create", type: "Expense", currency: "PKR", amount: "250.50", date: today, account: "5000", bank: "1000", description: "Snacks again" });
    await advance(exp.document, "Submitted", "Approved", "Posted");
    const line = (await pool.query("SELECT id FROM ledger WHERE document=$1 AND account='1000'", [exp.document])).rows[0];
    await act({ action: "match", statement: s1.id, ledger: line.id });
    await expect(act({ action: "match", statement: s1.id, ledger: line.id })).rejects.toThrow("Duplicate record");
  });

  it("suggests and auto-adds bank rules in priority order, in both approval modes", async () => {
    const rule = (fields: Record<string, unknown>) => act({ action: "saveBankRule", field: "description", operator: "contains", direction: "any", ...fields });
    const uber = (await rule({ name: "Uber", value: "uber", direction: "out", account: "5100", auto: true, priority: 10 })).rule;
    const review = (await rule({ name: "Large Uber", value: "UBER", direction: "out", min_amount: "1000", account: "5200", auto: false, priority: 5 })).rule;
    const capital = (await rule({ name: "Capital", value: "cap-", field: "reference", operator: "starts", direction: "in", account: "3000", auto: true })).rule;
    await expect(rule({ name: "Bad", value: "x", account: "1000" })).rejects.toThrow("Choose an active expense");
    await expect(rule({ name: "Bad", value: "x", account: "5000", min_amount: "10", max_amount: "5" })).rejects.toThrow("minimum amount is larger");
    await expect(rule({ name: "Bad", value: "x", account: "5000", operator: "regex" })).rejects.toThrow("how the text is compared");
    expect((await read("bankRules")).map((r: { name: string }) => r.name)).toEqual(["Large Uber", "Uber", "Capital"]);

    const categorised = async (reference: string) =>
      (await pool.query("SELECT d.* FROM statements s JOIN bank_categories c ON c.statement=s.id JOIN documents d ON d.id=c.document WHERE s.reference=$1", [reference])).rows[0];
    // Approvals on (the test default): auto-add creates draft bank entries.
    const imported = await act({
      action: "statement",
      bank: "1000",
      rows: [
        { date: today, reference: "R-1", amount: "-450", description: "Uber trip" },
        { date: today, reference: "R-2", amount: "-1500", description: "UBER   corporate" }, // the suggest-only rule has a lower priority number
        { date: today, reference: "CAP-7", amount: "20000", description: "owner" },
        { date: today, reference: "R-4", amount: "100", description: "uber refund" }, // money in: no rule
      ],
    });
    expect(imported).toMatchObject({ imported: 4, autoAdded: 2 });
    const r1 = await categorised("R-1");
    expect(r1.status).toBe("Draft");
    expect(r1.data.lines).toEqual([{ account: "1000", debit: "0", credit: "450.00" }, { account: "5100", debit: "450.00", credit: "0" }]);
    expect((await categorised("CAP-7")).data.lines[1]).toMatchObject({ account: "3000", credit: "20000.00" });
    expect(await categorised("R-2")).toBeUndefined();
    expect(await categorised("R-4")).toBeUndefined();
    expect((await act({ action: "runBankRules" })).autoAdded).toBe(0);

    await act({ action: "settings", approvals: false });
    try {
      // Without the suggest-only rule, R-2 now falls to the auto-add Uber rule; with approvals off it posts and matches.
      await act({ action: "deleteBankRule", id: review });
      await rule({ id: uber, name: "Uber", value: "uber", direction: "out", account: "5100", auto: true, priority: 10, memo: "Ride hailing" });
      expect((await act({ action: "runBankRules" })).autoAdded).toBe(1);
      const r2 = await categorised("R-2");
      expect(r2).toMatchObject({ status: "Posted" });
      expect(r2.data.description).toBe("Ride hailing");
      expect((await pool.query("SELECT account,debit,credit FROM ledger WHERE document=$1 ORDER BY debit DESC", [r2.id])).rows).toEqual([
        { account: "5100", debit: 150000, credit: 0 },
        { account: "1000", debit: 0, credit: 150000 },
      ]);
      expect((await read("matches")).some((m: { statement: string }) => m.statement === (r2.data.bankStatement as string))).toBe(true);
      // Inactive rules are ignored.
      await rule({ id: capital, name: "Capital", value: "cap-", field: "reference", operator: "starts", direction: "in", account: "3000", auto: true, active: false });
      expect((await act({ action: "statement", bank: "1000", rows: [{ date: today, reference: "CAP-8", amount: "500", description: "owner" }] })).autoAdded).toBe(0);
      expect(await trialBalance()).toBe(0);
    } finally {
      await act({ action: "settings", approvals: true });
      for (const r of await read("bankRules")) await act({ action: "deleteBankRule", id: r.id });
    }
    await expect(act({ action: "deleteBankRule", id: uber })).rejects.toThrow("Rule not found");
  });

  it("reconciles bank and credit card accounts against statements", async () => {
    await act({ action: "account", id: "1060", name: "Recon bank", type: "Bank", currency: "PKR" });
    await act({ action: "account", id: "2150", name: "Recon card", type: "Liability", currency: "PKR", creditCard: true });
    await act({ action: "settings", approvals: false });
    try {
      const post = async (body: Record<string, unknown>) => (await act({ action: "create", currency: "PKR", rate: "1", date: today, ...body })).document as string;
      const line = async (doc: string, account: string) => (await pool.query("SELECT id FROM ledger WHERE document=$1 AND account=$2", [doc, account])).rows[0].id as string;
      const deposit = await line(await post({ type: "Bank deposit", amount: "10000", bank: "1060", account: "3000", description: "Opening funds" }), "1060");
      const exp1Doc = await post({ type: "Expense", amount: "2500", bank: "1060", account: "5000", description: "Hosting" });
      const exp1 = await line(exp1Doc, "1060");
      const exp2 = await line(await post({ type: "Expense", amount: "1000", bank: "1060", account: "5000", description: "Domain" }), "1060");
      const exp3 = await line(await post({ type: "Expense", amount: "300", bank: "1060", account: "5000", description: "Late fee", date: "2026-11-20" }), "1060");
      // A line matched to an imported bank line is ticked when the reconciliation starts.
      await act({ action: "statement", bank: "1060", rows: [{ date: today, reference: "REC-1", amount: "-2500", description: "hosting" }] });
      const stmt = (await read("statements")).find((s: { reference: string }) => s.reference === "REC-1");
      await act({ action: "match", statement: stmt.id, ledger: exp1 });

      const first = (await act({ action: "reconcileStart", account: "1060", statement_date: today, ending: "7500" })).id;
      const rec = async (id: string) => (await read("reconciliations")).find((r: { id: string }) => r.id === id);
      expect(await rec(first)).toMatchObject({ status: "In progress", beginning: 0, ending: 750000, cleared: [exp1] });
      await expect(act({ action: "reconcileStart", account: "1060", statement_date: today, ending: "1" })).rejects.toThrow("already in progress");
      await expect(act({ action: "reconcileStart", account: "5000", statement_date: today, ending: "1" })).rejects.toThrow("PKR bank or credit card");
      await expect(act({ action: "reconcileFinish", id: first, cleared: [exp1] })).rejects.toThrow("difference must be 0.00");
      await expect(act({ action: "reconcileSave", id: first, cleared: [exp3] })).rejects.toThrow("dated after the statement ending date");
      expect(await act({ action: "reconcileSave", id: first, cleared: [exp1, exp2] })).toMatchObject({ clearedBalance: -350000, difference: 1100000 });
      expect(await act({ action: "reconcileFinish", id: first, cleared: [deposit, exp1] })).toMatchObject({ difference: 0, increaseCount: 1, decreaseCount: 1 });
      expect(await rec(first)).toMatchObject({ status: "Reconciled", finisher: OWNER.id });
      await expect(act({ action: "reconcileFinish", id: first, cleared: [] })).rejects.toThrow("already finished");

      await expect(act({ action: "reconcileStart", account: "1060", statement_date: today, ending: "1" })).rejects.toThrow("must be after the last reconciled statement");
      const second = (await act({ action: "reconcileStart", account: "1060", statement_date: "2026-11-30", ending: "6200" })).id;
      expect(await rec(second)).toMatchObject({ beginning: 750000, cleared: [] });
      await expect(act({ action: "reconcileSave", id: second, cleared: [exp1] })).rejects.toThrow("already reconciled");
      await expect(act({ action: "reconcileUndo", id: first })).rejects.toThrow("Only the latest reconciliation");
      await act({ action: "reconcileFinish", id: second, cleared: [exp2, exp3] });

      // Undo is owner-only and only for the latest reconciliation; it reopens with ticks kept, then can be discarded.
      await expect(runAction("member-1", { action: "reconcileUndo", id: second })).rejects.toThrow("Only an owner");
      await act({ action: "reconcileUndo", id: second, reason: "Wrong statement" });
      const reopened = await rec(second);
      expect(reopened).toMatchObject({ status: "In progress", finisher: null });
      expect([...reopened.cleared].sort()).toEqual([exp2, exp3].sort());
      await act({ action: "reconcileDiscard", id: second });
      expect(await rec(second)).toBeUndefined();
      await expect(act({ action: "reconcileDiscard", id: first })).rejects.toThrow("Only a reconciliation in progress");

      // Credit card: charges raise the balance owed, payments lower it.
      const charge = await line(await post({ type: "Journal", amount: "0", description: "Card purchase", lines: [{ account: "5000", debit: "400", credit: "0" }, { account: "2150", debit: "0", credit: "400" }] }), "2150");
      const payment = await line(await post({ type: "Pay down credit card", amount: "150", bank: "1000", account: "2150", description: "Card payment" }), "2150");
      const card = (await act({ action: "reconcileStart", account: "2150", statement_date: today, ending: "250" })).id;
      expect(await act({ action: "reconcileFinish", id: card, cleared: [charge, payment] })).toMatchObject({ increase: 40000, decrease: 15000, clearedBalance: 25000, difference: 0 });
      expect(await trialBalance()).toBe(0);
      // Release the card journal so the later Purchase & JV reset test can remove journals.
      await act({ action: "reconcileUndo", id: card });
      await act({ action: "reconcileDiscard", id: card });
    } finally {
      await act({ action: "settings", approvals: true });
    }
  });

  it("creates recurring transactions on schedule, on demand and after fixing a failed template", async () => {
    await act({ action: "settings", approvals: false });
    try {
      const post = async (body: Record<string, unknown>) => (await act({ action: "create", currency: "PKR", rate: "1", date: "2026-11-01", ...body })).document as string;
      const save = (fields: Record<string, unknown>) => act({ action: "saveRecurring", interval: "weekly", every: 1, start_date: "2026-11-01", ...fields });
      const tpl = async (id: string) => (await read("recurring")).find((t: { id: string }) => t.id === id);
      const copies = async (name: string) =>
        (await pool.query("SELECT d.* FROM audit a JOIN documents d ON d.id=a.record WHERE a.action='Created from recurring template' AND a.detail=$1 ORDER BY d.date", [name])).rows;

      await act({ action: "party", type: "Customer", name: "Recurring customer" });
      const customer = (await read("core")).parties.find((p: { name: string }) => p.name === "Recurring customer").id;
      const rentDoc = await post({ type: "Expense", amount: "1200", bank: "1000", account: "5100", description: "Rent" });
      const rent = (await save({ name: "Office rent", mode: "scheduled", source: rentDoc })).template;
      const sale = (await save({ name: "Weekly sale", mode: "scheduled", source: await post({ type: "Sales receipt", party: customer, amount: "500", bank: "1000", account: "4000" }) })).template;
      const accrual = (await save({ name: "Accrual", mode: "scheduled", interval: "daily", end_date: "2026-11-03", source: await post({ type: "Journal", amount: "0", description: "Daily accrual", lines: [{ account: "5000", debit: "10", credit: "0" }, { account: "3000", debit: "0", credit: "10" }] }) })).template;
      await expect(save({ name: "office RENT", mode: "unscheduled", source: rentDoc })).rejects.toThrow("already exists");
      const charge = await post({ type: "Delayed charge", party: customer, amount: "10", account: "4000" });
      await expect(save({ name: "Charge", mode: "unscheduled", source: charge })).rejects.toThrow("cannot be made recurring");
      await expect(act({ action: "runRecurring", asOf: "2099-01-01" })).rejects.toThrow("in advance");

      // A deleted customer makes the sale template fail; the others still run, and the failed one keeps its date.
      await act({ action: "deleteParty", id: customer });
      expect(await act({ action: "runRecurring", asOf: "2026-11-15" })).toMatchObject({ created: 6, failed: 1 });
      expect((await copies("Office rent")).map((d: { date: string; status: string }) => [d.date, d.status])).toEqual([
        ["2026-11-01", "Posted"], ["2026-11-08", "Posted"], ["2026-11-15", "Posted"],
      ]);
      expect(await tpl(rent)).toMatchObject({ next_date: "2026-11-22", last_date: "2026-11-15", runs: 3, last_error: null, active: true });
      expect(await tpl(accrual)).toMatchObject({ next_date: "2026-11-04", runs: 3, active: false }); // ended on 3 Nov
      expect(await tpl(sale)).toMatchObject({ next_date: "2026-11-01", runs: 0 });
      expect((await tpl(sale)).last_error).toMatch(/deleted/);
      expect(await act({ action: "runRecurring", asOf: "2026-11-15" })).toMatchObject({ created: 0, failed: 1 });
      await act({ action: "restoreParty", id: customer });
      expect(await act({ action: "runRecurring", asOf: "2026-11-15" })).toMatchObject({ created: 3, failed: 0 });
      expect((await copies("Weekly sale")).every((d: { party: string; amount: number }) => d.party === customer && d.amount === 50000)).toBe(true);

      // Bills get a dated reference (bills are unique per supplier reference); unscheduled templates are used on demand.
      await act({ action: "party", type: "Supplier", name: "Recurring supplier" });
      const supplier = (await read("core")).parties.find((p: { name: string }) => p.name === "Recurring supplier").id;
      const bill = await post({ type: "Bill", party: supplier, reference: "HOST", reason: "Monthly hosting", documentLines: [{ item: null, description: "Hosting", quantity: "1", rate: "300", account: "5000", game: "" }] });
      const hosting = (await save({ name: "Hosting bill", mode: "unscheduled", source: bill })).template;
      const first = (await act({ action: "useRecurring", id: hosting, date: "2026-11-05" })).document;
      await act({ action: "useRecurring", id: hosting, date: "2026-11-06" });
      expect(await docById(first)).toMatchObject({ amount: 30000, status: "Posted" });
      expect((await docById(first)).data.reference).toBe("HOST-2026-11-05");
      expect(await tpl(hosting)).toMatchObject({ next_date: null, runs: 2 });

      // A due reminder is created on its date and moves to the next one; paused templates do not run.
      const reminder = (await save({ name: "Card fee", mode: "reminder", interval: "monthly", start_date: "2026-11-10", source: await post({ type: "Expense", amount: "50", bank: "1000", account: "5200", description: "Card fee" }) })).template;
      expect((await docById((await act({ action: "useRecurring", id: reminder })).document)).date).toBe("2026-11-10");
      expect(await tpl(reminder)).toMatchObject({ next_date: "2026-12-10" });
      await save({ id: rent, name: "Office rent", mode: "scheduled", start_date: "2026-11-01", next_date: "2026-11-22", active: false });
      await expect(act({ action: "useRecurring", id: rent })).rejects.toThrow("inactive");
      await act({ action: "deleteRecurring", id: accrual });
      expect(await tpl(accrual)).toBeUndefined();
      expect(await trialBalance()).toBe(0);
    } finally {
      await act({ action: "settings", approvals: true });
    }
  });

  it("records attachments, links them on save, and limits who can move or delete them", async () => {
    const file = (n: number, extra: Record<string, unknown> = {}) => ({ key: `test/${n}.pdf`, name: `receipt ${n}.pdf`, contentType: "application/pdf", size: 1000, ...extra });
    await expect(recordAttachment(OWNER.id, file(0, { contentType: "text/html" }))).rejects.toThrow("Upload a PDF");
    await expect(recordAttachment(OWNER.id, file(0, { size: 5 * 1024 * 1024 }))).rejects.toThrow("up to 4 MB");
    const a1 = await recordAttachment(OWNER.id, file(1, { name: "taxi/../receipt<1>.pdf" }));
    expect(a1).toMatchObject({ document: null, uploader: OWNER.id, name: "taxi_.._receipt_1_.pdf" });
    const a2 = await recordAttachment(OWNER.id, file(2));
    const expense = { action: "create", type: "Expense", currency: "PKR", amount: "75", date: today, account: "5100", bank: "1000", description: "Taxi" };

    // Files uploaded before the first save are linked by the save; only the uploader's own new files can be claimed.
    const saved = await act({ ...expense, attachments: [a1.id] });
    const row = async (id: string) => (await read("attachments")).find((a: { id: string }) => a.id === id);
    expect(await row(a1.id)).toMatchObject({ document: saved.document });
    const before = (await pool.query("SELECT count(*)::int n FROM documents")).rows[0].n;
    await expect(runAction("member-1", { ...expense, attachments: [a2.id] })).rejects.toThrow("your own new uploads");
    expect((await pool.query("SELECT count(*)::int n FROM documents")).rows[0].n).toBe(before); // the whole save rolled back
    await expect(act({ ...expense, attachments: [a1.id] })).rejects.toThrow("your own new uploads"); // already linked

    // Any member can add a file to a saved transaction; moving, detaching and deleting are for the uploader or an owner.
    const m1 = await recordAttachment("member-1", file(3, { document: saved.document }));
    expect(m1.document).toBe(saved.document);
    await expect(runAction("member-1", { action: "linkAttachment", id: a2.id, document: saved.document })).rejects.toThrow("your own new uploads");
    await act({ action: "linkAttachment", id: a2.id, document: saved.document });
    await expect(runAction("member-1", { action: "unlinkAttachment", id: a2.id })).rejects.toThrow("Only the person who uploaded");
    await runAction("member-1", { action: "unlinkAttachment", id: m1.id });
    expect(await row(m1.id)).toMatchObject({ document: null });
    await expect(removeAttachment("member-1", a2.id)).rejects.toThrow("Only the person who uploaded");
    expect(await removeAttachment(OWNER.id, a2.id)).toBe("test/2.pdf");
    expect(await row(a2.id)).toBeUndefined();
    await expect(act({ action: "linkAttachment", id: a1.id, document: "missing" })).rejects.toThrow("Transaction not found");
  });

  it("saves private and shared custom reports with owner-only changes", async () => {
    const save = (fields: Record<string, unknown>, user = OWNER.id) => runAction(user, { action: "saveCustomReport", base: "profit-and-loss-by-month", settings: { range: { preset: "thisFY" }, hidden: [2] }, ...fields });
    const visible = async (user: { id: string; name: string; email: string }) => ((await readResource("customReports", user)) as { name: string }[]).map((r) => r.name);
    const member = { id: "member-1", name: "Team Member", email: "member@gamivision.com" };

    const mine = (await save({ name: "Monthly P&L (mine)" })).report;
    const shared = (await save({ name: "Monthly P&L (team)", shared: true })).report;
    await expect(save({ name: "monthly p&l (MINE)" })).rejects.toThrow("already have a custom report with this name");
    await expect(save({ name: "Bad", base: "nope" })).rejects.toThrow("Choose a standard report");
    await expect(save({ name: "Bad", settings: { hidden: [0] } })).rejects.toThrow("Invalid hidden columns");
    await expect(save({ name: "Bad", settings: { range: { preset: "custom", from: "27/11/2026" } } })).rejects.toThrow("Invalid custom dates");

    // Private reports are visible only to their creator; shared ones to everyone.
    expect(await visible(OWNER)).toEqual(expect.arrayContaining(["Monthly P&L (mine)", "Monthly P&L (team)"]));
    expect(await visible(member)).toEqual(["Monthly P&L (team)"]);
    // A member can save their own (even with the same name as someone else's), but not change the owner's.
    const theirs = (await save({ name: "Monthly P&L (mine)", settings: { filter: "Hosting" } }, member.id)).report;
    await expect(save({ id: shared, name: "Renamed" }, member.id)).rejects.toThrow("Only the person who saved this report");
    await expect(runAction(member.id, { action: "deleteCustomReport", id: mine })).rejects.toThrow("Only the person who saved this report");
    // An owner can manage any custom report; the base report cannot change.
    await save({ id: theirs, name: "Member report, checked", settings: { filter: "Hosting" } });
    await expect(save({ id: theirs, name: "x", base: "profit-and-loss" })).rejects.toThrow("keeps its standard report");
    const row = (await pool.query("SELECT owner, name, settings FROM custom_reports WHERE id=$1", [theirs])).rows[0];
    expect(row).toEqual({ owner: member.id, name: "Member report, checked", settings: { filter: "Hosting" } });
    await act({ action: "deleteCustomReport", id: theirs });
    expect(await visible(member)).toEqual(["Monthly P&L (team)"]);
  });

  it("keeps planned cash items with creator-or-owner changes and feeds the forecast", async () => {
    const save = (fields: Record<string, unknown>, user = OWNER.id) => runAction(user, { action: "saveCashPlanItem", date: "2026-12-10", description: "Publisher advance", amount: "2000", direction: "in", ...fields });
    await expect(save({ amount: "0" })).rejects.toThrow();
    await expect(save({ direction: "sideways" })).rejects.toThrow("money in or money out");
    await expect(save({ repeat: "monthly", until: "2026-11-01" })).rejects.toThrow("end date cannot be before");
    const advance = (await save({})).item;
    const payroll = (await save({ description: "Payroll", amount: "600", direction: "out", repeat: "weekly", until: "2026-12-31" }, "member-1")).item;
    const plan = (await read("cashPlan")) as PlanItem[];
    expect(plan.map((p) => [p.description, p.amount, p.direction, p.repeat])).toEqual([["Publisher advance", 200000, "in", "none"], ["Payroll", 60000, "out", "weekly"]]);
    // Members change their own items; owners can change anyone's.
    await expect(save({ id: advance, amount: "1" }, "member-1")).rejects.toThrow("Only the person who added this item");
    await save({ id: payroll, description: "Payroll", amount: "650", direction: "out", repeat: "weekly", until: "2026-12-31" });
    const books = { ...(await read("core")), ledger: await read("ledger"), documents: await read("documents"), allocations: await read("allocations") };
    const events = forecastEvents(books, "2026-12-01", "2026-12-31", [], (await read("cashPlan")) as PlanItem[]).filter((e) => e.source === "planned");
    expect(events.map((e) => [e.date, e.amount])).toEqual([["2026-12-10", 200000], ["2026-12-10", -65000], ["2026-12-17", -65000], ["2026-12-24", -65000], ["2026-12-31", -65000]]);
    await expect(runAction("member-1", { action: "deleteCashPlanItem", id: advance })).rejects.toThrow("Only the person who added this item");
    await act({ action: "deleteCashPlanItem", id: advance });
    await runAction("member-1", { action: "deleteCashPlanItem", id: payroll });
    expect(await read("cashPlan")).toEqual([]);
  });

  it("deletes and restores drafts and parties", async () => {
    const draft = await act({ action: "create", type: "Expense", currency: "PKR", amount: "10", date: today, account: "5100", bank: "1000", description: "draft" });
    await act({ action: "deleteDocument", id: draft.document });
    expect((await read("deletedDocuments")).some((d: { id: string }) => d.id === draft.document)).toBe(true);
    await act({ action: "restoreDocument", id: draft.document });
    expect((await docById(draft.document)).status).toBe("Draft");
    await act({ action: "deleteParty", id: supplier });
    await expect(act({ action: "create", type: "Supplier quotation", workflow: true, purchaseMinimal: true, party: supplier, currency: "PKR", amount: "5", date: today, description: "x" })).rejects.toThrow("supplier/customer is deleted");
    await act({ action: "restoreParty", id: supplier });
  });

  it("loads all demo groups, balances, then removes and restores them", async () => {
    for (let group = 0; group < 6; group++) {
      const r = await act({ action: "demoStep", group, date: today });
      expect(r.ok).toBe(true);
    }
    expect((await act({ action: "demoStep", group: 3, date: today })).alreadyLoaded).toBe(true);
    expect((await docByNumber("DEMO-PUR-PAYMENT-40000")).status).toBe("Posted");
    expect((await docByNumber("DEMO-USD-PAYMENT")).status).toBe("Posted");
    expect((await docByNumber("DEMO-EXPENSE-AWAITING-APPROVAL")).status).toBe("Submitted");
    expect(await trialBalance()).toBe(0);
    const preview = await act({ action: "demoCleanupPreview" });
    expect(preview.counts.documents).toBeGreaterThan(20);
    const before = (await pool.query("SELECT COUNT(*) c FROM documents")).rows[0].c;
    await act({ action: "demoCleanup" });
    expect((await pool.query("SELECT COUNT(*) c FROM documents WHERE number LIKE 'DEMO-%'")).rows[0].c).toBe(0);
    expect(await trialBalance()).toBe(0);
    await act({ action: "demoRestore" });
    expect((await pool.query("SELECT COUNT(*) c FROM documents")).rows[0].c).toBe(before);
    expect((await read("core")).config.demoActive).toBe(true);
  }, 900_000); // hundreds of queries: slow when the test database is remote (Neon); took 5–10 min in Nov 2026

  it("can generate a fresh demo dataset after archiving without restoring old transactions", async () => {
    const old = await docByNumber("DEMO-PUR-PAYMENT-40000");
    await act({ action: "demoCleanup" });
    const before = (await pool.query("SELECT count(*) AS n FROM documents")).rows[0].n;
    for (let group = 0; group < 6; group++) await act({ action: "demoStep", group, date: today });
    expect((await docByNumber(old.number)).id).not.toBe(old.id);
    expect(await trialBalance()).toBe(0);
    await act({ action: "demoCleanup" });
    expect((await pool.query("SELECT count(*) AS n FROM documents")).rows[0].n).toBe(before);
  }, 900_000);

  it("clears and restores purchase & JV entries", async () => {
    await act({ action: "demoCleanup" });
    const preview = await act({ action: "purchaseJVResetPreview" });
    expect(preview.counts.documents).toBeGreaterThan(0);
    const before = (await pool.query("SELECT COUNT(*) c FROM documents")).rows[0].c;
    await act({ action: "purchaseJVReset" });
    expect((await pool.query("SELECT COUNT(*) c FROM documents WHERE type IN ('Bill','Journal','Order')")).rows[0].c).toBe(0);
    await act({ action: "purchaseJVRestore" });
    expect((await pool.query("SELECT COUNT(*) c FROM documents")).rows[0].c).toBe(before);
    expect(await trialBalance()).toBe(0);
  });

  it("serves every resource", async () => {
    for (const r of ["documents", "deletedDocuments", "ledger", "allocations", "budgets", "statements", "matches", "bankCategories", "bankRules", "reconciliations", "recurring", "attachments", "leads", "opportunities", "customerAgreements", "appointments", "customReports", "cashPlan", "periods", "audit"] as const) {
      expect(Array.isArray(await read(r))).toBe(true);
    }
    const audit = await read("audit");
    expect(audit.length).toBeGreaterThan(10);
    expect(typeof audit[0].created).toBe("string");
  });

  it("reschedules and completes appointments and carries them over when a lead converts", async () => {
    const { lead } = await act({ action: "saveLead", name: "Appointment prospect", status: "New" });
    const fields = { action: "saveAppointment", title: "Kickoff", lead, date: "2026-12-12", start_time: "10:30", end_time: "11:15" };
    await expect(act({ ...fields, end_time: "10:30" })).rejects.toThrow("after the start time");
    await expect(act({ ...fields, date: "2026-02-30" })).rejects.toThrow("Valid date");
    await expect(act({ ...fields, customer })).rejects.toThrow("Choose a lead or customer");
    const { appointment } = await act(fields, "member-1");
    const converted = await act({ action: "convertLead", id: lead });
    expect(await read("appointments")).toContainEqual(expect.objectContaining({ id: appointment, customer: converted.customer, lead: null }));
    const update = { ...fields, id: appointment, lead: null, customer: converted.customer, date: "2026-12-13", start_time: "11:00" };
    await act(update);
    expect(await read("appointments")).toContainEqual(expect.objectContaining({ id: appointment, date: "2026-12-13", start_time: "11:00" }));
    await act({ action: "finishAppointment", id: appointment, status: "Completed" });
    await expect(act(update)).rejects.toThrow("Only scheduled appointments");
    await expect(act({ action: "finishAppointment", id: appointment, status: "Cancelled" })).rejects.toThrow("Only scheduled appointments");
    expect(await read("audit")).toContainEqual(expect.objectContaining({ action: "Completed appointment", record: appointment }));
  });

  it("records proposal acceptance and drafts one linked non-posting contract", async () => {
    const before = await trialBalance();
    const fixture = { action: "saveCustomerAgreement", kind: "Proposal", customer, title: "Art production", scope: "Provide a set of character concepts", amount: "125.50", end_date: "2026-12-31" };
    await expect(act({ ...fixture, customer: supplier })).rejects.toThrow("Choose an active customer");
    const { agreement } = await act(fixture, "member-1");
    const transition = { action: "transitionCustomerAgreement", id: agreement };
    await expect(act({ ...transition, next: "Accepted" })).rejects.toThrow("status change");
    await expect(act({ action: "contractFromProposal", id: agreement })).rejects.toThrow("accepted proposal");
    await act({ ...transition, next: "Sent" });
    await expect(act({ ...fixture, id: agreement })).rejects.toThrow("Only drafts");
    await act({ ...transition, next: "Accepted" });
    const convert = { action: "contractFromProposal", id: agreement };
    const [first, retry] = await Promise.all([act(convert), act(convert)]);
    expect(first).toEqual(retry);
    const contract = first.agreement;
    const records = await read("customerAgreements");
    expect(records.filter((record: { proposal: string | null }) => record.proposal === agreement)).toHaveLength(1);
    expect(records).toContainEqual(expect.objectContaining({ id: contract, kind: "Contract", status: "Draft", customer, proposal: agreement, amount: 12550 }));
    await expect(act({ ...fixture, id: contract, kind: "Contract", customer: supplier })).rejects.toThrow("linked proposal");
    await expect(act({ ...fixture, id: contract, kind: "Contract", start_date: "2027-01-01", end_date: "2026-12-31" })).rejects.toThrow("end date");
    await act({ ...transition, id: contract, next: "Active" });
    await act({ ...transition, id: contract, next: "Completed" });
    expect(await trialBalance()).toBe(before);
    expect(await read("audit")).toContainEqual(expect.objectContaining({ action: "Contract marked completed", record: contract }));
  });

  it("gates AI settings on ownership, budget and a tested provider credential", async () => {
    await expect(act({ action: "agentSettings" }, "member-1")).rejects.toThrow("Only owners");
    const defaults = await act({ action: "agentSettings" });
    expect(defaults.settings).toMatchObject({ enabled: false, monthlyBudgetMicroUsd: null });
    expect(defaults.models).toContainEqual(expect.objectContaining({ provider: "openai", model_id: "gpt-5.4-mini-2026-03-17", is_default: true }));
    await expect(act({ action: "agentSettings", settings: { enabled: true } })).rejects.toThrow("monthly company budget");
    await act({ action: "agentBudgetRaise", monthlyBudgetMicroUsd: 10_000_000 });
    await expect(act({ action: "agentBudgetRaise", monthlyBudgetMicroUsd: 5_000_000 })).rejects.toThrow("higher than");
    const saved = await act({ action: "agentSettings", settings: { maxSteps: 3 } });
    expect(saved.settings).toMatchObject({ enabled: false, monthlyBudgetMicroUsd: 10_000_000, maxSteps: 3 });
    await expect(act({ action: "agentSettings", settings: { enabled: true } })).rejects.toThrow("working API key");
    await pool.query(
      "INSERT INTO agent_api_keys(provider,ciphertext,last_four,added_by,last_tested_at,last_test_passed) VALUES('openai','fixture','test',$1,now(),true)",
      [OWNER.id],
    );
    const enabled = await act({ action: "agentSettings", settings: { enabled: true } });
    expect(enabled.settings.enabled).toBe(true);
    await act({ action: "agentSettings", settings: { enabled: false } });
    await expect(act({ action: "agentIncidentReview", id: "missing" })).rejects.toThrow("Unreviewed agent incident not found");
  });

  it("tracks lead opportunities through customer conversion without duplicating the customer", async () => {
    const member = "member-1";
    const { lead } = await act({ action: "saveLead", name: "Studio prospect", email: "studio@example.com", status: "Qualified" }, member);
    const pipeline = { action: "saveOpportunity", title: "Co-development", lead, stage: "Discovery", amount: "1500.50", close_date: "2026-12-15" };
    const { opportunity } = await act(pipeline, member);
    await expect(act({ ...pipeline, lead: "missing" }, member)).rejects.toThrow("Choose an open lead");
    await expect(act({ ...pipeline, amount: "-1" }, member)).rejects.toThrow("positive amount");
    await expect(act({ ...pipeline, stage: "Invalid" }, member)).rejects.toThrow("Choose a pipeline stage");
    const first = await act({ action: "convertLead", id: lead }, member);
    const second = await act({ action: "convertLead", id: lead }, member);
    expect(first).toEqual(second);
    const { customer } = first;
    expect((await read("core")).parties).toContainEqual(expect.objectContaining({ id: customer, name: "Studio prospect", type: "Customer" }));
    expect(await read("leads")).toContainEqual(expect.objectContaining({ id: lead, customer }));
    await expect(act({ action: "saveLead", id: lead, name: "Changed", status: "New" }, member)).rejects.toThrow("unconverted");
    await expect(act(pipeline, member)).rejects.toThrow("Choose an open lead");
    expect(await read("opportunities")).toContainEqual(expect.objectContaining({ id: opportunity, customer, lead: null }));
    await act({ ...pipeline, lead: undefined, customer, id: opportunity, stage: "Won" }, member);
    expect(await read("opportunities")).toContainEqual(expect.objectContaining({ id: opportunity, stage: "Won", amount: 150050, customer }));
    expect(await read("audit")).toContainEqual(expect.objectContaining({ action: "Converted lead", record: customer }));
  });

  it("reclassifies posted lines in bulk with an audit trail and preserves reversals", async () => {
    await act({ action: "settings", approvals: false });
    const date = "2026-08-12";
    const expense = { action: "create", type: "Expense", date, currency: "PKR", amount: "15.25", account: "5000", bank: "1000", description: "Reclassify fixture", game: "Game A", department: "Production" };
    const first = await act(expense);
    const second = await act(expense);
    const postings = async (document: string) => (await pool.query("SELECT * FROM ledger WHERE document=$1 ORDER BY id", [document])).rows;
    const original = await postings(first.document);
    const lines = [first, second].map(({ document }) => document + "-0");
    const request = { action: "reclassify", from: "5000", to: "5100", lines, reason: "Move production expenses" };

    await expect(act(request, "member-1")).rejects.toThrow("Only an owner");
    await expect(act({ ...request, to: "1000" })).rejects.toThrow("same income or expense");
    await expect(act({ ...request, lines: [lines[0], "missing"] })).rejects.toThrow("posting lines changed");
    await act({ action: "period", month: date.slice(0, 7), closed: true, reason: "Lock fixture" });
    await expect(act(request)).rejects.toThrow("Accounting period is closed");
    expect(await postings(first.document)).toEqual(original);
    await act({ action: "period", month: date.slice(0, 7), closed: false, reason: "Unlock fixture" });

    await expect(act(request)).resolves.toEqual({ ok: true, count: 2 });
    expect(await postings(first.document)).toEqual(expect.arrayContaining([
      ...original,
      expect.objectContaining({ id: lines[0] + "-class-out", account: "5000", credit: 1525, date }),
      expect.objectContaining({ id: lines[0] + "-class-in", account: "5100", debit: 1525, date, game: "Game A", department: "Production" }),
    ]));
    await expect(act(request)).rejects.toThrow("posting lines changed");
    expect(await read("audit")).toContainEqual(expect.objectContaining({ action: "Reclassified transaction", record: second.document }));
    await act({ ...request, from: "5100", to: "5200", lines: [lines[0] + "-class-in"] });
    await act({ action: "transition", id: first.document, next: "Reversed", date, reason: "Reverse fixture" });
    const balances = new Map<string, number>();
    for (const { account, debit, credit } of await postings(first.document)) {
      balances.set(account, (balances.get(account) ?? 0) + debit - credit);
    }
    expect([...balances.values()]).toEqual([0, 0, 0, 0]);
    expect(await trialBalance()).toBe(0);
  });
});
