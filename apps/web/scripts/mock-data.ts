/**
 * Mock company data for local testing (`npm run db:seed`). Everything goes through the engine's
 * own actions (`runAction`), so the same rules, numbering, postings and audit entries apply as in
 * the app. Covers every app: settings, chart of accounts, products, customers and suppliers,
 * projects, team, six months of sales and purchases, banking (statement lines, rules, a finished
 * reconciliation), budgets, recurring templates, inventory, Customer Hub, mileage, cash planning
 * and a custom report. Runs once per database (settings row `mock-v1`).
 */
import { getPool } from "../src/server/db";
import { runAction } from "../src/server/erp/engine";

type Body = Record<string, unknown>;

/** yyyy-mm-dd, `months` back from today (day clamped to the month's length). */
function dayIn(today: string, monthsBack: number, day: number) {
  const [y, m] = today.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  const iso = d.toISOString().slice(0, 10);
  return iso > today ? today : iso;
}

/** What makes one mock company different from another: names and the size of its business. */
export type MockProfile = { name: string; domain: string; projects: [string, string, string]; scale: number; city: string };
export const DEFAULT_PROFILE: MockProfile = { name: "Crossy Games", domain: "crossygames", projects: ["Crossy Quest", "Neon Drift", "Puzzle Pals"], scale: 1, city: "Islamabad" };

const scaled = (v: unknown, k: number) => (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? String(Math.round(Number(v) * k * 100) / 100) : v);

export async function seedMock(owner: string, today: string, log: (line: string) => void = console.log, profile: MockProfile = DEFAULT_PROFILE) {
  const pool = getPool();
  if ((await pool.query("SELECT 1 FROM settings WHERE id='mock-v1'")).rowCount) {
    log("  mock data already loaded");
    return;
  }
  // Company-specific names, and money scaled by the company's size (quantities stay the same).
  const personalise = (body: Body): Body => {
    let text = JSON.stringify(body);
    for (const [from, to] of [
      ["Crossy Quest", profile.projects[0]],
      ["Neon Drift", profile.projects[1]],
      ["Puzzle Pals", profile.projects[2]],
      ["Crossy Games", profile.name],
      ["crossygames", profile.domain],
      ["Islamabad", profile.city],
    ] as const)
      text = text.split(from).join(to);
    const out = JSON.parse(text) as Body;
    if (profile.scale !== 1 && out.action === "create") {
      out.amount = scaled(out.amount, profile.scale);
      if (Array.isArray(out.lines)) out.lines = (out.lines as Body[]).map((l) => ({ ...l, rate: scaled(l.rate, profile.scale), amount: scaled(l.amount, profile.scale) }));
    }
    return out;
  };
  const act = (body: Body) => runAction(owner, personalise(body)) as Promise<Body>;
  const doc = async (body: Body) => String((await act({ action: "create", currency: "PKR", rate: "1", ...body })).document);
  const step = async (name: string, fn: () => Promise<unknown>) => {
    await fn();
    log(`✓ ${name}`);
  };
  const at = (monthsBack: number, day: number) => dayIn(today, monthsBack, day);

  // ── Company ────────────────────────────────────────────────────────────────────────────
  await step("company details, invoice style, exchange rates", async () => {
    await act({ action: "companyProfile", address: "Office 7, 3rd Floor, Silver Square\nBlue Area, Islamabad 44000", phone: "+92 51 2345678", email: "accounts@crossygames.example", ntn: "4512378-6", strn: "17-00-4512-378-19" });
    await act({ action: "invoiceStyle", accent: "#ff4800", showLogo: true });
    const usd = ["279.10", "278.60", "278.20", "277.90", "278.40", "278.80", "279.30"];
    const aed = ["76.00", "75.85", "75.70", "75.65", "75.80", "75.90", "76.05"];
    for (let m = 6; m >= 0; m--) {
      await act({ action: "exchangeRate", currency: "USD", date: at(m, 1), rate: usd[m] });
      await act({ action: "exchangeRate", currency: "AED", date: at(m, 1), rate: aed[m] });
    }
  });

  // ── Chart of accounts ──────────────────────────────────────────────────────────────────
  await step("chart of accounts", async () => {
    await act({ action: "account", id: "1030", name: "Meezan Bank current", type: "Bank", currency: "PKR" });
    await act({ action: "account", id: "2100", name: "Company Visa card", type: "Liability", currency: "PKR", creditCard: true });
    await act({ action: "account", id: "4100", name: "Ad revenue", type: "Revenue" });
    await act({ action: "account", id: "4200", name: "Merchandise sales", type: "Revenue" });
    await act({ action: "account", id: "5300", name: "Salaries", type: "Expense" });
    await act({ action: "account", id: "5400", name: "Software & subscriptions", type: "Expense" });
    await act({ action: "account", id: "5500", name: "Marketing", type: "Expense" });
    await act({ action: "account", id: "5600", name: "Office rent", type: "Expense" });
  });

  // ── Projects, team ─────────────────────────────────────────────────────────────────────
  const projects = ["Crossy Quest", "Neon Drift", "Puzzle Pals"];
  const employees: string[] = [];
  await step("projects and employees", async () => {
    for (const name of projects) await act({ action: "createProject", name });
    for (const [name, email] of [["Ayesha Khan", "ayesha@crossygames.example"], ["Bilal Ahmed", "bilal@crossygames.example"], ["Sana Riaz", "sana@crossygames.example"], ["Omar Farooq", ""]])
      employees.push(String((await act({ action: "createEmployee", name, email })).employee));
  });

  // ── Products & services ────────────────────────────────────────────────────────────────
  const items: Record<string, string> = {};
  await step("products and services", async () => {
    const list: [string, string, string, string | null, string | null, string, string][] = [
      ["art", "Game art production", "service", "250000", null, "4000", ""],
      ["codev", "Co-development sprint", "service", "600000", null, "4000", ""],
      ["porting", "Console porting", "service", "400000", null, "4000", ""],
      ["ads", "Ad campaign credits", "non-stock", null, "50000", "", "5500"],
      ["tee", "Crossy Quest T-shirt", "stock", "2500", "1200", "4200", "5000"],
      ["figure", "Collector's figurine", "stock", "9000", "4000", "4200", "5000"],
    ];
    for (const [key, name, type, sales_price, purchase_cost, income_account, expense_account] of list)
      items[key] = String((await act({ action: "saveItem", name, sku: key.toUpperCase() + "-01", type, sales_price, purchase_cost, income_account, expense_account, active: true })).item);
  });

  // ── Customers and suppliers ────────────────────────────────────────────────────────────
  const customers: Record<string, string> = {};
  const suppliers: Record<string, string> = {};
  await step("customers and suppliers", async () => {
    const add = async (type: "Customer" | "Supplier", name: string, email: string, address: string) => {
      await act({ action: "party", type, name, email, address });
      const { rows } = await pool.query<{ id: string }>("SELECT id FROM parties WHERE name=$1 AND type=$2", [name, type]);
      return rows[0].id;
    };
    customers.nova = await add("Customer", "Nova Play Publishing", "billing@novaplay.example", "21 Gulberg III\nLahore 54660");
    customers.pixel = await add("Customer", "PixelForge Studios", "ap@pixelforge.example", "Plot 12, Clifton Block 5\nKarachi 75600");
    customers.blue = await add("Customer", "Bluewave Games (Dubai)", "finance@bluewave.example", "Office 1203, Media City\nDubai, UAE");
    customers.kite = await add("Customer", "Kite Mobile Ads", "accounts@kitemobile.example", "14 F-7 Markaz\nIslamabad 44000");
    customers.zen = await add("Customer", "Zen Arcade", "hello@zenarcade.example", "88 Saddar Road\nPeshawar 25000");
    suppliers.cloud = await add("Supplier", "CloudNest Hosting", "billing@cloudnest.example", "Suite 4, Tech Park\nIslamabad 44000");
    suppliers.merch = await add("Supplier", "PrintPak Merchandise", "orders@printpak.example", "Industrial Area, Sundar\nLahore 53000");
    suppliers.sound = await add("Supplier", "Studio Echo Sound", "invoices@studioecho.example", "5 Zamzama Boulevard\nKarachi 75600");
    suppliers.space = await add("Supplier", "Blue Area Properties", "rent@bap.example", "Blue Area\nIslamabad 44000");
    suppliers.soft = await add("Supplier", "DevTools Licensing", "sales@devtools.example", "Remote");
  });

  // ── Sales: estimates → orders → deliveries → invoices → payments, six months ──────────────
  const invoices: string[] = [];
  await step("sales cycle (estimates, orders, deliveries, invoices, payments)", async () => {
    const plan: [number, string, string, string, number][] = [
      // months back, customer, item, project, units
      [5, "nova", "codev", "Crossy Quest", 2],
      [5, "pixel", "art", "Neon Drift", 3],
      [4, "nova", "codev", "Crossy Quest", 2],
      [4, "kite", "art", "Puzzle Pals", 2],
      [3, "pixel", "porting", "Neon Drift", 1],
      [3, "nova", "codev", "Crossy Quest", 3],
      [2, "zen", "art", "Puzzle Pals", 4],
      [2, "pixel", "porting", "Neon Drift", 2],
      [1, "nova", "codev", "Crossy Quest", 2],
      [1, "kite", "art", "Puzzle Pals", 3],
      [0, "pixel", "art", "Neon Drift", 2],
      [0, "zen", "porting", "Puzzle Pals", 1],
    ];
    const rates: Record<string, number> = { art: 250000, codev: 600000, porting: 400000 };
    for (const [m, c, item, game, units] of plan) {
      const amount = String(rates[item] * units);
      const lines = [{ item: items[item], description: "", quantity: String(units), rate: String(rates[item]), account: "4000", game }];
      const base = { party: customers[c], account: "4000", workflow: true, game, date: at(m, 3), amount, lines };
      const quote = await doc({ ...base, type: "Sales quotation", description: `Estimate for ${game}` });
      const order = await doc({ ...base, type: "Sales order", related: quote, date: at(m, 5), description: `Order for ${game}` });
      const delivery = await doc({ ...base, type: "Delivery", related: order, date: at(m, 12), description: `Delivered ${game} work` });
      const invoice = await doc({ ...base, type: "Invoice", related: order, fulfilment: delivery, date: at(m, 14), terms: "Net 30", description: `${game} work`, customerMessage: "Thank you for working with Crossy Games." });
      invoices.push(invoice);
      // Older invoices are paid in full; the last two months stay open or part-paid.
      if (m >= 2) await doc({ type: "Receipt", party: customers[c], related: invoice, amount, date: at(m - 1, 10), bank: "1000", description: "Payment received", evidence: `IBFT-${c.toUpperCase()}-${m}` });
      else if (m === 1) await doc({ type: "Receipt", party: customers[c], related: invoice, amount: String(Number(amount) / 2), date: at(0, 2), bank: "1000", description: "Part payment", evidence: `IBFT-${c.toUpperCase()}-PART` });
    }
    // Open estimates that have not been ordered yet.
    await doc({ type: "Sales quotation", party: customers.blue, account: "4000", workflow: true, date: at(0, 8), amount: "1800000", description: "Porting estimate, Bluewave", lines: [{ item: items.porting, description: "", quantity: "3", rate: "600000", account: "4000", game: "Neon Drift" }] });
    await doc({ type: "Sales quotation", party: customers.zen, account: "4000", workflow: true, date: at(0, 9), amount: "500000", description: "Art estimate, Zen Arcade", lines: [{ item: items.art, description: "", quantity: "2", rate: "250000", account: "4000", game: "Puzzle Pals" }] });
  });

  await step("sales receipts, credit note, ad revenue in USD", async () => {
    for (const [m, qty] of [[3, 40], [2, 55], [1, 70], [0, 35]] as const)
      await doc({ type: "Sales receipt", party: customers.zen, account: "4200", date: at(m, 20), bank: "1000", amount: String(2500 * qty), description: "Merch sales at events", lines: [{ item: items.tee, description: "", quantity: String(qty), rate: "2500", account: "4200", game: "Crossy Quest" }] });
    await doc({ type: "Customer credit", party: customers.pixel, related: invoices[10], account: "4000", date: at(0, 20), amount: "50000", description: "Credit for a late art delivery" }); // PixelForge, this month
    for (const m of [4, 3, 2, 1]) await doc({ type: "Bank deposit", currency: "USD", rate: "1", bank: "1010", account: "4100", date: at(m, 25), amount: String(900 + m * 120), description: "Ad network payout" });
  });

  // ── Purchases ──────────────────────────────────────────────────────────────────────────
  const recurringSources: string[] = [];
  await step("expenses, cheques and card spend", async () => {
    for (let m = 5; m >= 0; m--) {
      const rent = await doc({ type: "Expense", party: suppliers.space, account: "5600", bank: "1000", date: at(m, 1), amount: "180000", description: "Office rent" });
      if (m === 0) recurringSources.push(rent);
      await doc({ type: "Expense", party: suppliers.soft, account: "5400", bank: "1000", date: at(m, 4), amount: String(42000 + m * 500), description: "Engine and tool licences", game: "Crossy Quest" });
      await doc({ type: "Expense", account: "5300", bank: "1030", date: at(m, 28), amount: "950000", description: "Salaries" });
      await doc({ type: "Credit card credit", party: suppliers.soft, account: "5400", bank: "2100", date: at(m, 18), amount: "2500", description: "Refund of an unused seat" });
    }
    await doc({ type: "Cheque", party: suppliers.sound, account: "5000", bank: "1000", date: at(2, 9), amount: "120000", description: "Soundtrack session", reference: "CHQ-100231" });
    await doc({ type: "Transfer", account: "1030", bank: "1000", date: at(5, 2), amount: "3000000", description: "Fund payroll account" });
    await doc({ type: "Transfer", account: "1030", bank: "1000", date: at(2, 2), amount: "3000000", description: "Fund payroll account" });
  });

  await step("purchase cycle (quotes, orders, item receipts, bills, bill payments)", async () => {
    const plan: [number, string, string, string, number, number][] = [
      // months back, supplier, item, account, quantity, rate
      [4, "cloud", "", "5400", 1, 85000],
      [3, "sound", "", "5000", 1, 210000],
      [2, "cloud", "", "5400", 1, 90000],
      [1, "merch", "tee", "5000", 200, 1200],
      [1, "merch", "figure", "5000", 50, 4000],
      [0, "cloud", "", "5400", 1, 92000],
    ];
    for (const [m, s, item, account, quantity, rate] of plan) {
      const amount = String(quantity * rate);
      const lines = [{ item: item ? items[item] : null, description: item ? "" : "Cloud hosting and storage", quantity: String(quantity), rate: String(rate), account, game: "Crossy Quest" }];
      const p = { party: suppliers[s], account, workflow: true, amount, lines, purchaseMinimal: true };
      const quote = await doc({ ...p, type: "Supplier quotation", date: at(m, 2), quantity: String(quantity), description: "Quotation" });
      const order = await doc({ ...p, type: "Order", related: quote, date: at(m, 4), quantity: String(quantity), description: "Purchase order" });
      const grn = await doc({ ...p, type: "Acceptance", related: order, date: at(m, 9), quantity: String(quantity), description: "Goods and services received" });
      const bill = await doc({ ...p, type: "Bill", related: order, fulfilment: grn, date: at(m, 10), terms: "Net 15", reference: `INV-${s.toUpperCase()}-${m}${quantity}`, quantity: String(quantity), description: "Supplier bill" });
      if (m >= 2) await doc({ type: "Payment", party: suppliers[s], related: bill, amount, date: at(m, 25), bank: "1000", description: "Bill payment", evidence: `PAY-${s.toUpperCase()}-${m}` });
    }
    // A purchase order still waiting for delivery.
    const quote = await doc({ type: "Supplier quotation", party: suppliers.merch, account: "5000", workflow: true, purchaseMinimal: true, date: at(0, 6), amount: "120000", quantity: "100", description: "Hoodie quotation" });
    await doc({ type: "Order", party: suppliers.merch, account: "5000", workflow: true, purchaseMinimal: true, related: quote, date: at(0, 7), amount: "120000", quantity: "100", description: "Hoodie order" });
  });

  // ── Inventory ──────────────────────────────────────────────────────────────────────────
  await step("stock adjustments", async () => {
    await act({ action: "recordStockAdjustment", item: items.tee, date: at(0, 3), quantity: "-4", reason: "Damaged in transit" });
    await act({ action: "recordStockAdjustment", item: items.figure, date: at(0, 3), quantity: "2", unitCost: "4000", reason: "Found in storage count" });
  });

  // ── Banking ────────────────────────────────────────────────────────────────────────────
  await step("bank statement lines, rules, categorising and matching", async () => {
    await act({ action: "saveBankRule", name: "Card processing fees", field: "description", operator: "contains", value: "PROCESSING FEE", direction: "out", account: "5100", auto: false, priority: 1, active: true });
    await act({ action: "saveBankRule", name: "Coffee and snacks", field: "description", operator: "contains", value: "CAFE", direction: "out", account: "5000", auto: false, priority: 2, active: true });
    const rows = [
      { date: at(0, 1), reference: "BS-0001", amount: "-180000", description: "BLUE AREA PROPERTIES RENT" },
      { date: at(0, 4), reference: "BS-0002", amount: "-42000", description: "DEVTOOLS LICENSING" },
      { date: at(0, 6), reference: "BS-0003", amount: "-1450", description: "STRIPE PROCESSING FEE" },
      { date: at(0, 7), reference: "BS-0004", amount: "-3200", description: "GLORIA JEANS CAFE" },
      { date: at(0, 9), reference: "BS-0005", amount: "-18500", description: "PTCL INTERNET" },
      { date: at(0, 11), reference: "BS-0006", amount: "25000", description: "OWNER TOP-UP" },
    ];
    await act({ action: "statement", bank: "1000", rows });
    const { rows: lines } = await pool.query<{ id: string; reference: string }>("SELECT id, reference FROM statements WHERE bank='1000'");
    const byRef = (r: string) => lines.find((l) => l.reference === r)!.id;
    // Match the rent and licence lines to the expenses already in the books.
    for (const [ref, amount] of [["BS-0001", 18000000], ["BS-0002", 4200000]] as const) {
      const { rows: [line] } = await pool.query<{ id: string }>(
        "SELECT l.id FROM ledger l JOIN documents d ON d.id=l.document WHERE l.account='1000' AND l.credit=$1 AND d.date=$2 AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.ledger=l.id) LIMIT 1",
        [amount, rows.find((r) => r.reference === ref)!.date],
      );
      if (line) await act({ action: "match", statement: byRef(ref), ledger: line.id });
    }
    await act({ action: "bankCategorize", statement: byRef("BS-0006"), account: "3000", description: "Owner top-up" });
    // BS-0003 and BS-0004 get rule suggestions; BS-0005 stays for review.
  });

  await step("finished reconciliation for Meezan Bank", async () => {
    const statementDate = at(1, 28);
    const { rows } = await pool.query<{ id: string; amount: number }>(
      "SELECT id, debit-credit AS amount FROM ledger WHERE account='1030' AND date<=$1 ORDER BY date,id",
      [statementDate],
    );
    const ending = rows.reduce((s, r) => s + Number(r.amount), 0);
    const { id } = await act({ action: "reconcileStart", account: "1030", statement_date: statementDate, ending: (ending / 100).toFixed(2) });
    await act({ action: "reconcileFinish", id, cleared: rows.map((r) => r.id) });
  });

  // ── Planning and reporting ─────────────────────────────────────────────────────────────
  await step("budgets, recurring templates, cash plan, custom report", async () => {
    for (let m = 2; m >= -1; m--) {
      const month = (m >= 0 ? at(m, 1) : dayIn(at(0, 28), -1, 1)).slice(0, 7);
      await act({ action: "budget", month, account: "5400", amount: "50000", game: "" });
      await act({ action: "budget", month, account: "5500", amount: "150000", game: "" });
      await act({ action: "budget", month, account: "5300", amount: "950000", game: "" });
    }
    if (recurringSources[0]) await act({ action: "saveRecurring", source: recurringSources[0], name: "Office rent", mode: "scheduled", interval: "monthly", every: 1, start_date: dayIn(at(0, 28), -1, 1) });
    await act({ action: "saveCashPlanItem", date: dayIn(at(0, 28), -1, 15), description: "Publisher milestone from Nova Play", amount: "2400000", direction: "in", repeat: "none" });
    await act({ action: "saveCashPlanItem", date: dayIn(at(0, 28), -1, 20), description: "Quarterly tax payment", amount: "650000", direction: "out", repeat: "none" });
    await act({ action: "saveCustomReport", base: "profit-and-loss-by-month", name: "P&L by month (this FY)", shared: true, settings: { range: { preset: "thisFY" }, hidden: [] } });
  });

  // ── Customer Hub ───────────────────────────────────────────────────────────────────────
  await step("leads, opportunities, proposals, contracts, appointments", async () => {
    const lead1 = String((await act({ action: "saveLead", name: "Orbit Games", email: "bd@orbitgames.example", status: "Qualified", notes: "Met at Gamescom Asia" })).lead);
    const lead2 = String((await act({ action: "saveLead", name: "Lahore Indie Collective", email: "team@lic.example", status: "New" })).lead);
    await act({ action: "saveLead", name: "Old prospect", status: "Lost" });
    await act({ action: "saveOpportunity", title: "Orbit co-development", lead: lead1, stage: "Proposal", amount: "3600000", close_date: dayIn(at(0, 28), -1, 30) });
    await act({ action: "saveOpportunity", title: "Bluewave porting", customer: customers.blue, stage: "Negotiation", amount: "1800000", close_date: dayIn(at(0, 28), -1, 15) });
    await act({ action: "saveOpportunity", title: "Kite art retainer", customer: customers.kite, stage: "Discovery", amount: "900000", close_date: dayIn(at(0, 28), -2, 1) });
    await act({ action: "saveOpportunity", title: "Zen Arcade season 2", customer: customers.zen, stage: "Won", amount: "1200000", close_date: at(1, 20) });
    const proposal = String((await act({ action: "saveCustomerAgreement", kind: "Proposal", customer: customers.blue, title: "Console port of Neon Drift", scope: "Port and certify Neon Drift for two consoles", amount: "1800000", end_date: dayIn(at(0, 28), -3, 28) })).agreement);
    await act({ action: "transitionCustomerAgreement", id: proposal, next: "Sent" });
    const contract = String((await act({ action: "saveCustomerAgreement", kind: "Contract", customer: customers.nova, title: "Crossy Quest co-development", scope: "Two developers per sprint for six months", amount: "7200000", end_date: dayIn(at(0, 28), -4, 28) })).agreement);
    await act({ action: "transitionCustomerAgreement", id: contract, next: "Active" });
    await act({ action: "saveAppointment", title: "Orbit kickoff call", lead: lead1, date: dayIn(at(0, 28), -1, 3), start_time: "11:00", end_time: "11:45", location: "Google Meet" });
    await act({ action: "saveAppointment", title: "Indie collective intro", lead: lead2, date: dayIn(at(0, 28), -1, 6), start_time: "15:00", end_time: "15:30" });
  });

  // ── Team time and mileage ──────────────────────────────────────────────────────────────
  await step("time activities and mileage", async () => {
    for (const [i, employee] of employees.entries())
      for (let d = 1; d <= 5; d++) {
        const date = new Date(Date.parse(today) - (d + i) * 86_400_000).toISOString().slice(0, 10);
        await act({ action: "recordTimeActivity", employee, date, minutes: 240 + 30 * ((d + i) % 4), description: `${projects[(d + i) % 3]} development` });
      }
    await act({ action: "saveMileageTrip", date: at(0, 5), origin: "Office", destination: "Nova Play, Lahore", purpose: "Milestone review", category: "business", kilometres: "376.4" });
    await act({ action: "saveMileageTrip", date: at(0, 12), origin: "Office", destination: "PrintPak, Lahore", purpose: "Merch sample check", category: "business", kilometres: "381.0" });
    await act({ action: "saveMileageTrip", date: at(1, 18), origin: "Office", destination: "Airport", purpose: "Gamescom Asia trip", category: "business", kilometres: "28.6" });
  });

  await pool.query("INSERT INTO settings(id,data) VALUES('mock-v1',$1)", [JSON.stringify({ loaded: new Date().toISOString(), today })]);
}
