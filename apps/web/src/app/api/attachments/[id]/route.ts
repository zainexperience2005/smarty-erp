import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { getAttachment, removeAttachment, toHttpError } from "@/server/erp/engine";
import { deleteObject, signedUrl } from "@/server/storage";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "no-store" };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });
const fail = (e: unknown) => {
  if ((e as { status?: number }).status === 503) return error((e as Error).message, 503);
  const detail = toHttpError(e);
  return error(detail.error, detail.status);
};

/** Opens an attachment for a signed-in member: redirects to a 5-minute signed link (`?download=1` to save). */
export async function GET(req: NextRequest, { params }: Context) {
  try {
    if (!(await getSessionUser(req.headers))) return error("Sign in required", 401);
    const a = await getAttachment((await params).id);
    const url = await signedUrl(a.key, { contentType: a.content_type, name: a.name, download: req.nextUrl.searchParams.has("download") });
    return NextResponse.redirect(url, { status: 302, headers });
  } catch (e) {
    return fail(e);
  }
}

/** Deletes an attachment (uploader or owner): the row first, then the stored file. */
export async function DELETE(req: NextRequest, { params }: Context) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return error("Sign in required", 401);
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return error("Invalid request origin", 403);
    const key = await removeAttachment(user.id, (await params).id);
    await deleteObject(key).catch((e) => console.error("[attachments] stored file not deleted", key, e));
    return NextResponse.json({ ok: true }, { headers });
  } catch (e) {
    return fail(e);
  }
}
