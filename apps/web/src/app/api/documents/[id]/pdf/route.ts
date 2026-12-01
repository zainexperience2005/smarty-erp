import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { toHttpError } from "@/server/erp/engine";
import { documentPdf } from "@/server/erp/document-pdf";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "no-store" };

/** GET /api/documents/<id>/pdf — the document as a PDF (inline; `?download=1` to save). Phase 11.5. */
export async function GET(req: NextRequest, { params }: Context) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401, headers });
    const { model, pdf } = await documentPdf(user, (await params).id);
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
