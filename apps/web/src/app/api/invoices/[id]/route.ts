import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { transaction } from "@/server/db";
import { toHttpError, uid } from "@/server/erp/engine";
import { documentPdf } from "@/server/erp/document-pdf";
import { sendInvoiceEmail } from "@/server/mail";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "no-store" };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });
const filename = (number: string) => `invoice-${number.replace(/[^a-z0-9-]/gi, "-")}.pdf`;

export async function GET(req: NextRequest, { params }: Context) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return error("Sign in required", 401);
    const { doc: invoice, pdf } = await documentPdf(user, (await params).id);
    if (invoice.type !== "Invoice") return error("Invoice not found", 404);
    return new NextResponse(Uint8Array.from(pdf), {
      headers: {
        ...headers,
        "Content-Type": "application/pdf",
        "Content-Disposition": `${req.nextUrl.searchParams.has("download") ? "attachment" : "inline"}; filename="${filename(invoice.number)}"`,
      },
    });
  } catch (e) {
    const detail = toHttpError(e);
    return error(detail.error, detail.status);
  }
}

export async function POST(req: NextRequest, { params }: Context) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return error("Sign in required", 401);
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return error("Invalid request origin", 403);
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") ?? "")) return error("JSON body required", 415);
    const body = await req.json().catch(() => null);
    const to = typeof body?.to === "string" ? body.to.trim() : "";
    if (to.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(to))
      return error("Enter one valid email address", 400);
    const { doc: invoice, company, pdf } = await documentPdf(user, (await params).id);
    if (invoice.type !== "Invoice") return error("Invoice not found", 404);
    if (invoice.status !== "Posted") return error("Post the invoice before sending it", 409);
    try {
      await sendInvoiceEmail({ to, number: invoice.number, company: company.name, message: invoice.data.customerMessage, filename: filename(invoice.number), pdf });
    } catch {
      return error("The mail server did not confirm delivery", 502);
    }
    try {
      await transaction((db) => db.query("INSERT INTO audit(id,actor,action,record,detail) VALUES($1,$2,$3,$4,$5)", [uid(), user.id, "Sent invoice email", invoice.id, to]));
    } catch (e) {
      console.error("Could not audit the sent invoice", invoice.id, e);
    }
    return NextResponse.json({ ok: true }, { headers });
  } catch (e) {
    const detail = toHttpError(e);
    return error(detail.error, detail.status);
  }
}
