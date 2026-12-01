import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { archiveThread, deleteThread, isThreadId, loadThread, moveThread, renameThread } from "@/server/agent/threads";

type Context = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

async function owner(req: NextRequest, params: Context["params"]) {
  const user = await getSessionUser(req.headers);
  const { id } = await params;
  return { user, id: isThreadId(id) ? id : null };
}

/** One of the user's conversations with its messages (404 for anyone else's). */
export async function GET(req: NextRequest, { params }: Context) {
  const { user, id } = await owner(req, params);
  if (!user) return json({ error: "Sign in required" }, 401);
  const messages = id ? await loadThread(user.id, id) : null;
  return messages ? json({ messages }) : json({ error: "Conversation not found" }, 404);
}

/** Rename with {title}, archive / unarchive with {archived}, or move with {folder} (a folder id, or null for none). */
export async function PATCH(req: NextRequest, { params }: Context) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
  const { user, id } = await owner(req, params);
  if (!user) return json({ error: "Sign in required" }, 401);
  const body = (await req.json().catch(() => null)) as { title?: unknown; archived?: unknown; folder?: unknown } | null;
  if (!id) return json({ error: "Conversation not found" }, 404);
  if (body && "folder" in body) {
    if (body.folder !== null && typeof body.folder !== "string") return json({ error: "Choose a folder" }, 400);
    return (await moveThread(user.id, id, body.folder)) ? json({ ok: true }) : json({ error: "Conversation or folder not found" }, 404);
  }
  if (typeof body?.archived === "boolean")
    return (await archiveThread(user.id, id, body.archived)) ? json({ ok: true }) : json({ error: "Conversation not found" }, 404);
  if (typeof body?.title !== "string") return json({ error: "Enter a title" }, 400);
  return (await renameThread(user.id, id, body.title)) ? json({ ok: true }) : json({ error: "Conversation not found" }, 404);
}

/** Archive (hide) a conversation, or delete it permanently with `?permanent=1`. */
export async function DELETE(req: NextRequest, { params }: Context) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
  const { user, id } = await owner(req, params);
  if (!user) return json({ error: "Sign in required" }, 401);
  const remove = req.nextUrl.searchParams.get("permanent") === "1" ? deleteThread : archiveThread;
  return id && (await remove(user.id, id)) ? json({ ok: true }) : json({ error: "Conversation not found" }, 404);
}
