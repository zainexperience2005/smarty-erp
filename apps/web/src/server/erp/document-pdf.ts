import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import PDFDocument from "pdfkit";
import { profileLines } from "../../erp/lib/company-profile";
import { documentPdfModel, hasPdf, statementPdfModel, type PdfModel } from "../../erp/lib/document-pdf";
import { DEFAULT_INVOICE_STYLE } from "../../erp/lib/invoice-style";
import type { Company, ErpData } from "../../erp/lib/types";
import { loadErpData } from "../assistant/data";
import { fail } from "./money";

type User = { id: string; name: string; email: string };

const INK = "#182335";
const MUTED = "#5b6472";
const MARGIN = 48;
const FOOTER = 36;

/** The PDF for one document the signed-in member can see (CLAUDE.md Phase 11.5). */
export async function documentPdf(user: User, id: string) {
  const S = await loadErpData(user);
  const doc = S.documents.find((d) => d.id === id && d.status !== "Deleted");
  if (!doc) fail("Transaction not found", 404);
  if (!hasPdf(doc!.type)) fail("This transaction type has no PDF", 400);
  const model = documentPdfModel(S, doc!);
  return { doc: doc!, model, company: S.config, pdf: await renderPdf(model, S.config) };
}

/** A customer statement PDF for a period. */
export async function statementPdf(user: User, customer: string, from: string, to: string) {
  const S: ErpData = await loadErpData(user);
  if (!S.parties.some((p) => p.id === customer && p.type === "Customer")) fail("Customer not found", 404);
  const model = statementPdfModel(S, customer, from, to);
  return { model, pdf: await renderPdf(model, S.config) };
}

async function logoFor(company: Pick<Company, "invoiceStyle">) {
  const style = company.invoiceStyle ?? DEFAULT_INVOICE_STYLE;
  if (!style.showLogo) return undefined;
  return style.logo ? Buffer.from(style.logo.slice(22), "base64") : readFile(path.join(process.cwd(), "public", "brand", "smarty-mark-256.png"));
}

/** Draws a PdfModel on A4: header, company and party blocks, line table, totals and "Page X of Y". */
export async function renderPdf(model: PdfModel, company: Pick<Company, "name" | "invoiceStyle" | "profile">): Promise<Buffer> {
  const style = company.invoiceStyle ?? DEFAULT_INVOICE_STYLE;
  const logo = await logoFor(company);
  const heading = model.number ? `${model.title} ${model.number}` : model.title;
  const pdf = new PDFDocument({ size: "A4", margin: MARGIN, bufferPages: true, info: { Title: heading, Author: company.name } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (c: Buffer) => chunks.push(c));
    pdf.once("end", () => resolve(Buffer.concat(chunks)));
    pdf.once("error", reject);
  });
  const left = MARGIN;
  const width = pdf.page.width - MARGIN * 2;
  const bottom = () => pdf.page.height - MARGIN - FOOTER;

  // Header: accent bar, logo, title.
  pdf.rect(left, MARGIN, width, 5).fill(style.accent);
  let y = MARGIN + 17;
  if (logo) {
    try {
      pdf.image(logo, left, y, { fit: [108, 48] });
    } catch {
      // A custom logo that cannot be decoded is skipped; the company name still prints.
    }
  }
  pdf.fillColor(INK).font("Helvetica-Bold").fontSize(22).text(heading, left, y + 6, { width, align: "right" });

  // Company block (left) and details (right).
  y = MARGIN + (logo ? 74 : 62);
  pdf.font("Helvetica-Bold").fontSize(11).fillColor(INK).text(company.name, left, y, { width: width * 0.55 });
  pdf.font("Helvetica").fontSize(9).fillColor(MUTED);
  for (const line of profileLines(company.profile)) pdf.text(line, { width: width * 0.55 });
  const companyEnd = pdf.y;
  let dy = y;
  for (const [k, v] of model.details) {
    pdf.font("Helvetica").fontSize(9).fillColor(MUTED).text(k, left + width * 0.6, dy, { width: width * 0.18 });
    pdf.font("Helvetica-Bold").fillColor(INK).text(v, left + width * 0.78, dy, { width: width * 0.22, align: "right" });
    dy = pdf.y + 2;
  }
  y = Math.max(companyEnd, dy) + 14;

  // Party block.
  if (model.party) {
    pdf.font("Helvetica").fontSize(8).fillColor(MUTED).text(model.partyLabel.toUpperCase(), left, y, { width: width * 0.55, characterSpacing: 0.5 });
    pdf.font("Helvetica-Bold").fontSize(11).fillColor(INK).text(model.party.name, { width: width * 0.55 });
    pdf.font("Helvetica").fontSize(9).fillColor(INK);
    for (const line of model.party.address.split("\n").map((l) => l.trim()).filter(Boolean)) pdf.text(line, { width: width * 0.55 });
    if (model.party.email) pdf.fillColor(MUTED).text(model.party.email, { width: width * 0.55 });
    y = pdf.y + 18;
  }

  // Line table; the header row repeats on every new page.
  const cols = model.columns.map((c) => ({ ...c, w: c.width * width }));
  const xs = cols.map((_, i) => left + cols.slice(0, i).reduce((s, c) => s + c.w, 0));
  const pad = 6;
  const header = () => {
    pdf.rect(left, y, width, 22).fill("#edf0f4");
    pdf.font("Helvetica-Bold").fontSize(9).fillColor(INK);
    cols.forEach((c, i) => pdf.text(c.label, xs[i] + pad, y + 7, { width: c.w - pad * 2, align: c.align ?? "left", lineBreak: false }));
    y += 28;
  };
  header();
  pdf.font("Helvetica").fontSize(9.5).fillColor(INK);
  for (const row of model.rows) {
    const h = Math.max(...row.map((cell, i) => pdf.heightOfString(cell || " ", { width: cols[i].w - pad * 2 })));
    if (y + h > bottom()) {
      pdf.addPage();
      y = MARGIN;
      header();
      pdf.font("Helvetica").fontSize(9.5).fillColor(INK);
    }
    row.forEach((cell, i) => pdf.text(cell, xs[i] + pad, y, { width: cols[i].w - pad * 2, align: cols[i].align ?? "left" }));
    y += h + 6;
    pdf.moveTo(left, y - 3).lineTo(left + width, y - 3).lineWidth(0.4).strokeColor("#d8dde4").stroke();
  }

  // Totals, kept together on one page.
  if (model.totals.length) {
    const need = model.totals.length * 18 + 12;
    if (y + need > bottom()) {
      pdf.addPage();
      y = MARGIN;
    }
    y += 6;
    for (const t of model.totals) {
      pdf.font(t.strong ? "Helvetica-Bold" : "Helvetica").fontSize(t.strong ? 11 : 10).fillColor(INK);
      pdf.text(t.label, left + width * 0.5, y, { width: width * 0.25, align: "right" });
      pdf.text(t.value, left + width * 0.75, y, { width: width * 0.25, align: "right" });
      y += 18;
    }
  }

  for (const text of [model.message, ...model.notes].filter(Boolean)) {
    pdf.font("Helvetica").fontSize(9.5).fillColor(text === model.message ? INK : MUTED);
    if (y + pdf.heightOfString(text, { width }) > bottom()) {
      pdf.addPage();
      y = MARGIN;
    }
    pdf.text(text, left, y + 10, { width });
    y = pdf.y;
  }

  // "Page X of Y" on every page.
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    pdf.switchToPage(range.start + i);
    const footerY = pdf.page.height - MARGIN - 12;
    pdf.font("Helvetica").fontSize(8).fillColor(MUTED);
    pdf.text(`${company.name} · ${heading}`, left, footerY, { width: width * 0.7, lineBreak: false });
    pdf.text(`Page ${i + 1} of ${range.count}`, left + width * 0.7, footerY, { width: width * 0.3, align: "right", lineBreak: false });
  }
  pdf.end();
  return done;
}
