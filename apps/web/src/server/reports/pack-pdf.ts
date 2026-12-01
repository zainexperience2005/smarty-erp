import "server-only";
import PDFDocument from "pdfkit";
import { fmt } from "../../erp/lib/format";
import type { ReportResult } from "../../erp/reports/reports";

/**
 * Management reports pack (CLAUDE.md §3.4, Phase 6.3): cover page, contents with page numbers,
 * then one section per report. Wide reports get landscape pages. Pure rendering — the caller runs
 * the reports with the same functions the screens use.
 */
export type PackSection = { name: string; period: string; result: ReportResult };
export type PackInput = { company: string; title: string; subtitle: string; preparedBy: string; period: string; generated: string; accent: string; logo?: Buffer; sections: PackSection[] };

const INK = "#182335";
const MUTED = "#5b6474";
const M = 44; // page margin
const cell = (v: string | number | null, money: boolean) => (v === null || v === "" ? "" : money && typeof v === "number" ? (v < 0 ? `(${fmt(-v)})` : fmt(v)) : String(v));

export async function renderPack(p: PackInput): Promise<Buffer> {
  const pdf = new PDFDocument({ size: "A4", margin: M, bufferPages: true, info: { Title: p.title, Author: p.company } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on("data", (c: Buffer) => chunks.push(c));
    pdf.once("end", () => resolve(Buffer.concat(chunks)));
    pdf.once("error", reject);
  });
  const width = () => pdf.page.width - 2 * M;
  const bottom = () => pdf.page.height - M - 24;

  // ── Cover ──
  pdf.rect(0, 0, pdf.page.width, 10).fill(p.accent);
  if (p.logo) {
    try {
      pdf.image(p.logo, M, 90, { fit: [140, 60] });
    } catch {
      // A logo that cannot be decoded is skipped; the company name is still shown.
    }
  }
  pdf.fillColor(INK).font("Helvetica-Bold").fontSize(28).text(p.title, M, 260, { width: width() });
  if (p.subtitle) pdf.moveDown(0.4).font("Helvetica").fontSize(14).fillColor(MUTED).text(p.subtitle, { width: width() });
  pdf.moveDown(1.6).fillColor(INK).font("Helvetica-Bold").fontSize(13).text(p.company);
  pdf.font("Helvetica").fontSize(11).fillColor(MUTED).text(p.period);
  pdf.text(`Prepared by ${p.preparedBy} · ${p.generated}`);

  // ── Contents (page numbers are filled in at the end) ──
  pdf.addPage();
  const contentsPage = pdf.bufferedPageRange().count - 1;
  pdf.fillColor(INK).font("Helvetica-Bold").fontSize(18).text("Contents", M, M);
  const contentsTop = pdf.y + 14;

  // ── Reports ──
  const starts: number[] = [];
  for (const s of p.sections) {
    const cols = s.result.cols;
    pdf.addPage({ size: "A4", margin: M, layout: cols.length > 6 ? "landscape" : "portrait" });
    starts.push(pdf.bufferedPageRange().count);
    const w = width();
    // Column widths: first column takes the rest; others share by type.
    const other = cols.length - 1;
    const small = other ? Math.min(110, Math.max(58, (w * 0.62) / other)) : 0;
    const widths = [w - small * other, ...cols.slice(1).map(() => small)];
    const xs = widths.map((_, i) => M + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const header = (continued: boolean) => {
      pdf.fillColor(INK).font("Helvetica-Bold").fontSize(15).text(s.name + (continued ? " (continued)" : ""), M, M, { width: w });
      pdf.font("Helvetica").fontSize(9).fillColor(MUTED).text(s.period, { width: w });
      const y = pdf.y + 8;
      pdf.rect(M, y, w, 18).fill("#edf0f4");
      pdf.fillColor(INK).font("Helvetica-Bold").fontSize(8);
      cols.forEach((c, i) => pdf.text(c.label, xs[i] + 4, y + 5, { width: widths[i] - 8, align: c.money ? "right" : "left", lineBreak: false, ellipsis: true }));
      pdf.y = y + 22;
    };
    header(false);
    if (!s.result.rows.length) pdf.font("Helvetica").fontSize(9).fillColor(MUTED).text("Nothing to report for this period.", M, pdf.y + 4);
    for (const r of s.result.rows) {
      const bold = !!r.kind;
      pdf.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
      const texts = r.cells.map((v, i) => cell(v, !!cols[i]?.money));
      const h = Math.max(12, ...texts.map((t, i) => pdf.heightOfString(t, { width: widths[i] - 8 - (i === 0 && r.indent ? 10 : 0) }))) + 3;
      if (pdf.y + h > bottom()) {
        pdf.addPage({ size: "A4", margin: M, layout: cols.length > 6 ? "landscape" : "portrait" });
        header(true);
        pdf.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
      }
      const y = pdf.y;
      if (r.kind === "section") pdf.rect(M, y - 1, w, h).fill("#f5f6f8");
      if (r.kind === "total") pdf.moveTo(M, y - 1).lineTo(M + w, y - 1).lineWidth(0.8).stroke(INK);
      pdf.fillColor(INK);
      texts.forEach((t, i) => {
        const indent = i === 0 && r.indent ? 10 : 0;
        const negative = cols[i]?.money && typeof r.cells[i] === "number" && (r.cells[i] as number) < 0;
        pdf.fillColor(negative ? "#b42318" : INK).text(t, xs[i] + 4 + indent, y + 1, { width: widths[i] - 8 - indent, align: cols[i]?.money ? "right" : "left" });
      });
      pdf.y = y + h;
    }
    if (s.result.note) pdf.moveDown(0.6).font("Helvetica-Oblique").fontSize(8).fillColor(MUTED).text(s.result.note, M, pdf.y, { width: w });
  }

  // ── Fill in contents and page footers ──
  const total = pdf.bufferedPageRange().count;
  pdf.switchToPage(contentsPage);
  let y = contentsTop;
  p.sections.forEach((s, i) => {
    pdf.font("Helvetica").fontSize(11).fillColor(INK).text(`${i + 1}. ${s.name}`, M, y, { width: width() - 40, lineBreak: false, ellipsis: true });
    pdf.text(String(starts[i]), M, y, { width: width(), align: "right" });
    y += 20;
  });
  for (let i = 1; i < total; i++) {
    pdf.switchToPage(i);
    pdf.page.margins.bottom = 0; // footer sits below the content area; don't let pdfkit add a page
    const fy = pdf.page.height - M + 8;
    pdf.font("Helvetica").fontSize(7.5).fillColor(MUTED);
    pdf.text(`${p.company} · ${p.title}`, M, fy, { width: width() / 2, lineBreak: false, ellipsis: true });
    pdf.text(`Page ${i + 1} of ${total}`, M, fy, { width: width(), align: "right", lineBreak: false });
  }
  pdf.end();
  return done;
}
