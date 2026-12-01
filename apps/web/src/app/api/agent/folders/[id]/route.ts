import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { deleteFolder, folderName, renameFolder } from "@/server/agent/threads";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const FOLDER_ID = /^[0-9a-f-]{36}$/;

async function owner(req: NextRequest, params: Context["params"]) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return { error: json({ error: "Invalid request origin" }, 403) };
  const user = await getSessionUser(req.headers);
  if (!user) return { error: json({ error: "Sign in required" }, 401) };
  const { id } = await params;
  return FOLDER_ID.test(id) ? { user, id } : { error: json({ error: "Folder not found" }, 404) };
}

/** Rename one of the user's folders: {name}. */
export async function PATCH(req: NextRequest, { params }: Context) {
  const o = await owner(req, params);
  if ("error" in o) return o.error;
  const name = folderName(((await req.json().catch(() => null)) as { name?: unknown } | null)?.name);
  if (typeof name !== "string") return json(name, 400);
  const done = await renameFolder(o.user.id, o.id, name);
  if (typeof done === "object") return json(done, 409);
  return done ? json({ ok: true }) : json({ error: "Folder not found" }, 404);
}

/** Delete one of the user's folders. Its conversations are kept and move back to the main list. */
export async function DELETE(req: NextRequest, { params }: Context) {
  const o = await owner(req, params);
  if ("error" in o) return o.error;
  return (await deleteFolder(o.user.id, o.id)) ? json({ ok: true }) : json({ error: "Folder not found" }, 404);
}
