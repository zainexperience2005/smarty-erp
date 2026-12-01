import "server-only";
import type { UIMessage } from "ai";
import { getPool, transaction, type Queryable } from "../db";

/**
 * Agent conversations (CLAUDE.md §7.4 agent_threads / agent_messages). A thread belongs to one user;
 * every function takes that user and never reads or writes anyone else's thread.
 */
export type ThreadSummary = { id: string; title: string; model: string; created: string; updated: string; archived: boolean; folder: string | null };
export type ChatFolder = { id: string; name: string; created: string };

const THREAD_ID = /^[A-Za-z0-9_-]{8,64}$/;
export const isThreadId = (id: unknown): id is string => typeof id === "string" && THREAD_ID.test(id);

/** First line of the first question, trimmed to a sidebar-friendly title. */
export function titleFrom(text: string) {
  const line = text.replace(/\s+/g, " ").trim();
  return (line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line) || "New conversation";
}

export const messageText = (m: Pick<UIMessage, "parts">) =>
  m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n").trim();

/** The user's conversations, newest first: the active list, or the archived one. */
export async function listThreads(userId: string, { archived = false, limit = 200 } = {}): Promise<ThreadSummary[]> {
  const { rows } = await getPool().query<ThreadSummary>(
    "SELECT id, title, model, created, updated, archived, folder FROM agent_threads WHERE user_id=$1 AND archived=$2 ORDER BY updated DESC LIMIT $3",
    [userId, archived, limit],
  );
  return rows;
}

/** The thread's messages in order, or null when it is not this user's (or does not exist). */
export async function loadThread(userId: string, threadId: string, db: Queryable = getPool()): Promise<UIMessage[] | null> {
  const owner = await db.query<{ user_id: string }>("SELECT user_id FROM agent_threads WHERE id=$1", [threadId]);
  if (!owner.rows[0] || owner.rows[0].user_id !== userId) return null;
  const { rows } = await db.query<{ id: string; role: UIMessage["role"]; parts: UIMessage["parts"]; metadata: unknown }>(
    "SELECT id, role, parts, metadata FROM agent_messages WHERE thread=$1 ORDER BY created, id",
    [threadId],
  );
  return rows.map((r) => ({ id: r.id, role: r.role, parts: r.parts, ...(r.metadata ? { metadata: r.metadata } : {}) }));
}

/** Creates the thread on its first message; refuses an id that belongs to someone else. */
export async function ensureThread(userId: string, threadId: string, firstText: string, model: string, folderId?: string): Promise<boolean> {
  return transaction(async (tx) => {
    const existing = await tx.query<{ user_id: string }>("SELECT user_id FROM agent_threads WHERE id=$1 FOR UPDATE", [threadId]);
    if (existing.rows[0]) return existing.rows[0].user_id === userId;
    if (folderId) {
      const folder = await tx.query("SELECT 1 FROM agent_chat_folders WHERE id=$1 AND user_id=$2 FOR KEY SHARE", [folderId, userId]);
      if (!folder.rowCount) return false;
    }
    const inserted = await tx.query(
      "INSERT INTO agent_threads(id,user_id,title,model,folder) VALUES($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING",
      [threadId, userId, titleFrom(firstText), model, folderId ?? null],
    );
    if (inserted.rowCount) return true;
    const concurrent = await tx.query<{ user_id: string }>("SELECT user_id FROM agent_threads WHERE id=$1 FOR UPDATE", [threadId]);
    return concurrent.rows[0]?.user_id === userId;
  });
}

/**
 * Saves the conversation after a run: inserts new messages, updates changed ones (a streamed
 * assistant message), keeps order by inserting with increasing timestamps.
 */
export async function saveThread(userId: string, threadId: string, messages: UIMessage[]) {
  await transaction(async (tx) => {
    const owner = await tx.query<{ user_id: string }>("SELECT user_id FROM agent_threads WHERE id=$1 FOR UPDATE", [threadId]);
    if (owner.rows[0]?.user_id !== userId) return;
    const known = new Set((await tx.query<{ id: string }>("SELECT id FROM agent_messages WHERE thread=$1", [threadId])).rows.map((r) => r.id));
    const base = Date.now();
    for (const [i, m] of messages.entries()) {
      if (m.role === "system") continue;
      if (known.has(m.id)) await tx.query("UPDATE agent_messages SET parts=$3, metadata=$4 WHERE id=$1 AND thread=$2", [m.id, threadId, JSON.stringify(m.parts), m.metadata ? JSON.stringify(m.metadata) : null]);
      else
        await tx.query("INSERT INTO agent_messages(id,thread,role,parts,metadata,created) VALUES($1,$2,$3,$4,$5,$6)", [
          m.id, threadId, m.role, JSON.stringify(m.parts), m.metadata ? JSON.stringify(m.metadata) : null, new Date(base + i).toISOString(),
        ]);
    }
    await tx.query("UPDATE agent_threads SET updated=now() WHERE id=$1", [threadId]);
  });
}

export async function renameThread(userId: string, threadId: string, title: string) {
  const t = title.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!t) return false;
  const r = await getPool().query("UPDATE agent_threads SET title=$3 WHERE id=$1 AND user_id=$2", [threadId, userId, t]);
  return (r.rowCount ?? 0) > 0;
}

export async function archiveThread(userId: string, threadId: string, archived = true) {
  const r = await getPool().query("UPDATE agent_threads SET archived=$3 WHERE id=$1 AND user_id=$2", [threadId, userId, archived]);
  return (r.rowCount ?? 0) > 0;
}

/**
 * Permanently deletes one of the user's conversations. Its messages go with it (ON DELETE CASCADE);
 * its runs stay, unlinked, so usage, cost and budgets are unchanged.
 */
export async function deleteThread(userId: string, threadId: string) {
  const r = await getPool().query("DELETE FROM agent_threads WHERE id=$1 AND user_id=$2", [threadId, userId]);
  return (r.rowCount ?? 0) > 0;
}

/** Deletes conversations not touched for `days` days (Agent settings › data retention). */
export async function pruneThreads(days: number) {
  if (!Number.isInteger(days) || days < 1) return 0;
  const r = await getPool().query("DELETE FROM agent_threads WHERE updated < now() - make_interval(days => $1)", [days]);
  return r.rowCount ?? 0;
}

// ── Folders: each user's own, for organising their conversations ─────────────────────────────

const MAX_FOLDERS = 100;
/** A folder name, or an error message. */
export function folderName(value: unknown): string | { error: string } {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name) return { error: "Enter a folder name" };
  if (name.length > 60) return { error: "Keep the folder name to 60 characters" };
  return name;
}

export async function listFolders(userId: string): Promise<ChatFolder[]> {
  const { rows } = await getPool().query<ChatFolder>("SELECT id, name, created FROM agent_chat_folders WHERE user_id=$1 ORDER BY lower(name)", [userId]);
  return rows;
}

/** Creates a folder; refuses a second folder with the same name (any case) for this user. */
export async function createFolder(userId: string, name: string): Promise<ChatFolder | { error: string }> {
  return transaction(async (tx) => {
    const count = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM agent_chat_folders WHERE user_id=$1", [userId]);
    if ((count.rows[0]?.n ?? 0) >= MAX_FOLDERS) return { error: `You can have up to ${MAX_FOLDERS} folders` };
    const { rows } = await tx.query<ChatFolder>(
      "INSERT INTO agent_chat_folders(id,user_id,name) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id, name, created",
      [crypto.randomUUID(), userId, name],
    );
    return rows[0] ?? { error: `You already have a folder named "${name}"` };
  });
}

export async function renameFolder(userId: string, folderId: string, name: string): Promise<boolean | { error: string }> {
  try {
    const r = await getPool().query("UPDATE agent_chat_folders SET name=$3 WHERE id=$1 AND user_id=$2", [folderId, userId, name]);
    return (r.rowCount ?? 0) > 0;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { error: `You already have a folder named "${name}"` };
    throw e;
  }
}

/** Deletes the folder only; its conversations stay and move back to the main list (ON DELETE SET NULL). */
export async function deleteFolder(userId: string, folderId: string) {
  const r = await getPool().query("DELETE FROM agent_chat_folders WHERE id=$1 AND user_id=$2", [folderId, userId]);
  return (r.rowCount ?? 0) > 0;
}

/** Moves one of the user's conversations into one of their folders, or out of any folder (null). */
export async function moveThread(userId: string, threadId: string, folderId: string | null) {
  const r = await getPool().query(
    `UPDATE agent_threads SET folder=$3 WHERE id=$1 AND user_id=$2
       AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM agent_chat_folders WHERE id=$3 AND user_id=$2))`,
    [threadId, userId, folderId],
  );
  return (r.rowCount ?? 0) > 0;
}
