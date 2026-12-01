import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDatabase } from "./helpers";
import { requireOwner, runAction } from "@/server/erp/engine";
import { loadErpData } from "@/server/assistant/data";
import { documentPdf, renderPdf, statementPdf } from "@/server/erp/document-pdf";
import { documentPdfModel, hasPdf, PDF_TITLES } from "@/erp/lib/document-pdf";
import { checkProfile } from "@/erp/lib/company-profile";
import type { Doc, ErpData } from "@/erp/lib/types";

/** Phase 11.5: one PDF renderer for every customer and supplier document, with company and party details. */
const owner = { id: "pdf-owner", name: "PDF owner", email: "pdf-owner@example.test" };
let pool: pg.Pool;
let S: ErpData;

/** The text of every page, via the same pdf.js build the agent uses. */
async function pdfText(bytes: Buffer) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const assets = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const pdf = await getDocument({ data: Uint8Array.from(bytes), standardFontDataUrl: join(assets, "standard_fonts") + sep }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    pages.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" ").replace(/\s+/g, " "));
  }
  return pages;
}

beforeAll(async () => {
  pool = await freshDatabase();
  await requireOwner(owner.id);
  for (let group = 0; group < 6; group++) await runAction(owner.id, { action: "demoStep", group, date: "2026-11-15" });
  await runAction(owner.id, { action: "companyProfile", address: "Plot 12, Street 4\nIslamabad", phone: "+92 51 1234567", email: "accounts@example.test", ntn: "1234567-8", strn: "17-00-1234-567-89" });
  const customer = (await pool.query<{ id: string }>("SELECT id FROM parties WHERE type='Customer' LIMIT 1")).rows[0].id;
  await runAction(owner.id, { action: "updateParty", id: customer, name: "[DEMO] Arcade Publishing", address: "45 Mall Road\nLahore" });
  S = await loadErpData(owner);
});
afterAll(async () => {
  await pool.end();
});

describe("company details and addresses", () => {
  it("validates the company profile", () => {
    expect(checkProfile({ email: "not-an-email" })).toBe("Enter a valid company email address");
    expect(checkProfile({ ntn: "x".repeat(21) })).toBe("Keep the NTN to 20 characters");
    expect(checkProfile({ phone: "+92 300 1234567", ntn: " 1234567-8 " })).toMatchObject({ phone: "+92 300 1234567", ntn: "1234567-8", address: "" });
  });

  it("stores the profile on the company and the address on the party", () => {
    expect(S.config.profile).toMatchObject({ phone: "+92 51 1234567", ntn: "1234567-8", strn: "17-00-1234-567-89" });
    expect(S.parties.find((p) => p.type === "Customer")?.address).toBe("45 Mall Road\nLahore");
  });

  it("lets only an owner change the company details", async () => {
    await expect(runAction("someone-else", { action: "companyProfile", phone: "+92 51 7654321" })).rejects.toThrow("Only an owner can change the company details");
  });
});

describe("document PDFs", () => {
  it("shows amount paid and balance due on the demo invoice", async () => {
    const invoice = S.documents.find((d) => d.number === "DEMO-SALES-INVOICE")!;
    const model = documentPdfModel(S, invoice);
    expect(model.totals).toEqual(expect.arrayContaining([
      { label: "Total", value: "PKR 150,000.00", strong: true },
      { label: "Amount paid", value: "PKR 100,000.00" },
      { label: "Balance due", value: "PKR 50,000.00", strong: true },
    ]));
    const [page] = await pdfText((await documentPdf(owner, invoice.id)).pdf);
    expect(page).toContain("Invoice DEMO-SALES-INVOICE");
    expect(page).toContain("Amount paid PKR 100,000.00");
    expect(page).toContain("Balance due PKR 50,000.00");
    expect(page).toContain("NTN 1234567-8");
    expect(page).toContain("45 Mall Road");
    expect(page).toContain("Page 1 of 1");
  });

  it("renders every document type that has a PDF, with totals that match the ledger", async () => {
    const types = new Set<string>();
    let checked = 0;
    for (const d of S.documents.filter((x) => hasPdf(x.type) && x.status !== "Deleted")) {
      const { model, pdf } = await documentPdf(owner, d.id);
      const text = (await pdfText(pdf)).join(" ");
      expect(text, d.number).toContain(`${PDF_TITLES[d.type]} ${d.number}`);
      types.add(d.type);
      // Posted PKR documents: the printed total equals what the ledger posted.
      const posted = S.ledger.filter((l) => l.document === d.id && !l.id.endsWith("-R"));
      if (d.status === "Posted" && d.currency === "PKR" && posted.length && d.type !== "Delivery") {
        const debits = posted.reduce((s, l) => s + l.debit, 0);
        const total = model.totals.find((t) => t.label === "Total" || t.label === "Amount received" || t.label === "Amount paid" && ["Receipt", "Payment"].includes(d.type));
        checked++;
        expect(total?.value, d.number).toBe(`PKR ${(debits / 100).toLocaleString("en-PK", { minimumFractionDigits: 2 })}`);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(4); // posted PKR invoice, bill and payments in the demo books
    // The demo books cover the main sales and purchase cycle.
    for (const type of ["Invoice", "Sales quotation", "Sales order", "Delivery", "Receipt", "Order", "Bill", "Payment"]) expect(types, type).toContain(type);
  });

  it("refuses documents without a PDF and unknown ids", async () => {
    const journal = S.documents.find((d) => d.type === "Journal")!;
    await expect(documentPdf(owner, journal.id)).rejects.toThrow("This transaction type has no PDF");
    await expect(documentPdf(owner, "missing")).rejects.toThrow("Transaction not found");
  });

  it("runs a 60-line document onto more than one page and repeats the header", async () => {
    const base = S.documents.find((d) => d.number === "DEMO-SALES-INVOICE")!;
    const lines = Array.from({ length: 60 }, (_, i) => ({
      position: i, item: null, description: `Level pack ${i + 1}`, quantity: "1", rate: 100_00, amount: 100_00, account: "4000", game: "",
    }));
    const long: Doc = { ...base, id: "long", number: "LONG-1", amount: 6_000_00, base: 6_000_00, document_lines: lines };
    const pages = await pdfText(await renderPdf(documentPdfModel({ ...S, documents: [...S.documents, long] }, long), S.config));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.at(-1)).toContain(`Page ${pages.length} of ${pages.length}`);
    for (const page of pages) expect(page).toContain("Description");
    expect(pages.join(" ")).toContain("Level pack 60");
    expect(pages.join(" ")).toContain("Total PKR 6,000.00");
  });

  it("prints a customer statement with opening and closing balances", async () => {
    const customer = S.parties.find((p) => p.type === "Customer")!;
    const [page] = await pdfText((await statementPdf(owner, customer.id, "2026-07-01", "2026-11-30")).pdf);
    expect(page).toContain("Statement");
    expect(page).toContain("Opening balance");
    expect(page).toContain("Closing balance");
    expect(page).toContain("45 Mall Road");
  });
});
