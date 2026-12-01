import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { loadErpData } from "@/server/assistant/data";
import { toHttpError } from "@/server/erp/engine";
import { renderPack } from "@/server/reports/pack-pdf";
import { parsePackRequest } from "@/erp/lib/management-pack";
import { DEFAULT_INVOICE_STYLE } from "@/erp/lib/invoice-style";
import { reportBySlug } from "@/erp/reports/reports";

export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };
const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** Management reports pack as a PDF (Reports › Management reports). Signed-in members only. */
export async function GET(req: NextRequest) {
  // Outside the try: reading the request makes the route dynamic, and Next.js signals that by throwing.
  const user = await getSessionUser(req.headers);
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401, headers });
  try {
    const request = parsePackRequest(req.nextUrl.searchParams, user.name);
    if (typeof request === "string") return NextResponse.json({ error: request }, { status: 400, headers });

    const S = await loadErpData(user);
    const style = S.config.invoiceStyle ?? DEFAULT_INVOICE_STYLE;
    const logo = style.showLogo
      ? style.logo
        ? Buffer.from(style.logo.slice(22), "base64")
        : await readFile(path.join(process.cwd(), "public", "brand", "smarty-mark-256.png")).catch(() => undefined)
      : undefined;
    const sections = request.reports.map((slug) => {
      const def = reportBySlug(slug)!;
      const range = def.mode === "asof" ? { from: "0000-01-01", to: request.to } : { from: request.from, to: request.to };
      return { name: def.name, period: def.mode === "asof" ? `As of ${longDate(request.to)}` : `${longDate(request.from)} – ${longDate(request.to)}`, result: def.run(S, { ...range, party: "" }) };
    });
    const pdf = await renderPack({
      company: S.config.name || "Smarty ERP",
      title: request.title,
      subtitle: request.subtitle,
      preparedBy: request.preparedBy,
      period: `${longDate(request.from)} – ${longDate(request.to)}`,
      generated: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Karachi" }),
      accent: style.accent,
      logo,
      sections,
    });
    const name = `${request.title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "management-report"}-${request.to}.pdf`;
    return new NextResponse(Uint8Array.from(pdf), {
      headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": `${req.nextUrl.searchParams.has("download") ? "attachment" : "inline"}; filename="${name}"` },
    });
  } catch (e) {
    const detail = toHttpError(e);
    return NextResponse.json({ error: detail.error }, { status: detail.status, headers });
  }
}
