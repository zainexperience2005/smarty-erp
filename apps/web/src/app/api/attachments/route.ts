import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { recordAttachment, toHttpError, uid } from "@/server/erp/engine";
import { deleteObject, putObject } from "@/server/storage";
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES, safeName, sniffType } from "@/erp/lib/attachments";

const headers = { "Cache-Control": "no-store" };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });

/**
 * Upload a receipt or attachment (multipart: `file`, optional `document`). The file's real type is
 * read from its bytes; it is stored in the private bucket, then recorded (and linked) in Postgres.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return error("Sign in required", 401);
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return error("Invalid request origin", 403);
    if (Number(req.headers.get("content-length") ?? 0) > MAX_ATTACHMENT_BYTES + 64 * 1024) return error("Files can be up to 4 MB", 413);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return error("Choose a file to upload", 400);
    if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) return error("Files can be up to 4 MB", 413);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffType(bytes);
    if (!type || !ATTACHMENT_TYPES[type]) return error("Upload a PDF, JPEG, PNG, WEBP or HEIC file", 415);
    const document = typeof form?.get("document") === "string" ? String(form!.get("document")) : "";
    const name = safeName(file.name);
    const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" }[type];
    const key = `attachments/${new Date().toISOString().slice(0, 7)}/${uid()}.${ext}`;
    await putObject(key, bytes, type);
    try {
      const attachment = await recordAttachment(user.id, { key, name, contentType: type, size: bytes.length, document: document || null });
      return NextResponse.json({ ok: true, attachment }, { headers });
    } catch (e) {
      await deleteObject(key).catch(() => undefined); // keep the bucket in step with the table
      throw e;
    }
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 503) return error((e as Error).message, 503);
    const detail = toHttpError(e);
    return error(detail.error, detail.status);
  }
}
