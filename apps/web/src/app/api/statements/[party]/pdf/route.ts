import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { toHttpError } from "@/server/erp/engine";
import { statementPdf } from "@/server/erp/document-pdf";

type Context = { params: Promise<{ party: string }> };
const headers = { "Cache-Control": "no-store" };
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/statements/<customer>/pdf?from=&to= — a customer statement PDF. Phase 11.5. */
export async function GET(req: NextRequest, { params }: Context) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401, headers });
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
    const from = req.nextUrl.searchParams.get("from") || "0000-01-01";
    const to = req.nextUrl.searchParams.get("to") || today;
    if (!isoDate.test(from) || !isoDate.test(to) || from > to) return NextResponse.json({ error: "Choose a valid period" }, { status: 400, headers });
    const { model, pdf } = await statementPdf(user, (await params).party, from, to);
    return new NextResponse(Uint8Array.from(pdf), {
      headers: {
        ...headers,
        "Content-Type": "application/pdf",
        "Content-Disposition": `${req.nextUrl.searchParams.has("download") ? "attachment" : "inline"}; filename="${model.filename}"`,
      },
    });
  } catch (e) {
    const detail = toHttpError(e);
    return NextResponse.json({ error: detail.error }, { status: detail.status, headers });
  }
}
