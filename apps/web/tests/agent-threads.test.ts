import { afterAll, beforeAll, expect, it } from "vitest";
import type pg from "pg";
import type { UIMessage } from "ai";
import { budgetAlerts } from "@/server/agent/budget";
import { readSettings } from "@/server/agent/settings";
import { freshDatabase } from "./helpers";
import { archiveThread, createFolder, deleteFolder, deleteThread, ensureThread, folderName, listFolders, listThreads, loadThread, moveThread, renameFolder, renameThread, saveThread, titleFrom } from "@/server/agent/threads";

let pool: pg.Pool;
let model: string;
beforeAll(async () => {
  pool = await freshDatabase();
  model = (await pool.query<{ id: string }>("SELECT id FROM agent_models LIMIT 1")).rows[0].id;
});
afterAll(async () => {
  await pool.end();
});

const text = (id: string, role: UIMessage["role"], t: string, metadata?: unknown): UIMessage => ({ id, role, parts: [{ type: "text", text: t }], ...(metadata ? { metadata } : {}) });

it("keeps each user's conversations private and in order, with each answer saved once", async () => {
  expect(titleFrom("  What   are my overdue invoices for the whole of the last financial year, by customer?  ")).toBe("What are my overdue invoices for the whole of the last fi…");
  expect(await ensureThread("u1", "thread-aaaa1111", "How much cash?", model)).toBe(true);
  expect(await ensureThread("u2", "thread-aaaa1111", "Taking over?", model)).toBe(false); // someone else's id
  const turn1 = [text("u-1", "user", "How much cash?"), text("msg-1", "assistant", "PKR 0.00", { model: "m", costMicroUsd: "12" })];
  await saveThread("u1", "thread-aaaa1111", turn1);
  // The streamed answer of turn 1 is updated in place; turn 2 adds two new rows.
  await saveThread("u1", "thread-aaaa1111", [...turn1.slice(0, 1), text("msg-1", "assistant", "PKR 0.00 in total", { model: "m" }), text("u-2", "user", "And yesterday?"), text("msg-2", "assistant", "Same.", { model: "m" })]);
  const stored = await loadThread("u1", "thread-aaaa1111");
  expect(stored?.map((m) => [m.id, m.role, (m.parts[0] as { text: string }).text])).toEqual([
    ["u-1", "user", "How much cash?"], ["msg-1", "assistant", "PKR 0.00 in total"], ["u-2", "user", "And yesterday?"], ["msg-2", "assistant", "Same."],
  ]);
  expect(stored?.[3].metadata).toEqual({ model: "m" });
  expect(await loadThread("u2", "thread-aaaa1111")).toBeNull();
  await saveThread("u2", "thread-aaaa1111", [text("x", "user", "injected")]); // ignored: not u2's thread
  expect((await loadThread("u1", "thread-aaaa1111"))?.length).toBe(4);

  expect((await listThreads("u1")).map((t) => t.title)).toEqual(["How much cash?"]);
  expect(await listThreads("u2")).toEqual([]);
  expect(await renameThread("u2", "thread-aaaa1111", "Mine now")).toBe(false);
  expect(await renameThread("u1", "thread-aaaa1111", "  Cash   check ")).toBe(true);
  expect((await listThreads("u1"))[0].title).toBe("Cash check");
  expect(await archiveThread("u1", "thread-aaaa1111")).toBe(true);
  expect(await listThreads("u1")).toEqual([]);
});

it("lists archived conversations separately and can move them back", async () => {
  const id = "thread-archive-1";
  expect(await ensureThread("u3", id, "Archive me", model)).toBe(true);
  expect((await listThreads("u3")).map((t) => t.id)).toEqual([id]);
  expect(await archiveThread("u4", id)).toBe(false); // not u4's
  expect(await archiveThread("u3", id)).toBe(true);
  expect(await listThreads("u3")).toEqual([]);
  expect((await listThreads("u3", { archived: true })).map((t) => [t.id, t.archived])).toEqual([[id, true]]);
  expect(await archiveThread("u3", id, false)).toBe(true);
  expect(await listThreads("u3", { archived: true })).toEqual([]);
  expect((await listThreads("u3")).map((t) => t.id)).toEqual([id]);
});

it("deletes only the user's own conversation, with its messages, and keeps run costs", async () => {
  const id = "thread-delete-1";
  expect(await ensureThread("u1", id, "Delete me", model)).toBe(true);
  await saveThread("u1", id, [text("d-1", "user", "Delete me"), text("d-2", "assistant", "OK")]);
  await pool.query("INSERT INTO agent_runs(id,thread,user_id,model,provider,status,cost_micro_usd) SELECT 'run-delete-1',$1,'u1',id,provider,'ok',42 FROM agent_models WHERE id=$2", [id, model]);
  expect(await deleteThread("u2", id)).toBe(false); // not u2's
  expect((await loadThread("u1", id))?.length).toBe(2);
  expect(await deleteThread("u1", id)).toBe(true);
  expect(await loadThread("u1", id)).toBeNull();
  expect((await pool.query("SELECT count(*)::int AS n FROM agent_messages WHERE thread=$1", [id])).rows[0].n).toBe(0);
  expect((await pool.query("SELECT thread, cost_micro_usd::int AS cost FROM agent_runs WHERE id='run-delete-1'")).rows[0]).toEqual({ thread: null, cost: 42 });
  expect(await deleteThread("u1", id)).toBe(false); // already gone
});

it("claims each budget alert once even when run completions overlap", async () => {
  const user = { id: "budget-member", name: "Budget Member" };
  const owner = "budget-owner";
  const run = "budget-test-run";
  await pool.query(
    "INSERT INTO agent_runs(id,user_id,model,provider,status,cost_micro_usd) SELECT $1,$2,id,provider,'ok',1000 FROM agent_models WHERE id=$3",
    [run, user.id, model],
  );
  const settings = {
    ...await readSettings(pool),
    monthlyBudgetMicroUsd: 1000,
    perUserBudgetMicroUsd: 1000,
    alertRecipients: { allOwners: true, users: [], emails: [], channels: ["in-app" as const] },
  };
  await Promise.all([budgetAlerts(settings, [owner], user, run), budgetAlerts(settings, [owner], user, run)]);
  const alerts = await pool.query("SELECT scope,threshold FROM agent_budget_alerts ORDER BY scope,threshold");
  expect(alerts.rows).toEqual(["company", "user"].flatMap((scope) => [50, 80, 100].map((threshold) => ({ scope, threshold }))));
  const notifications = await pool.query("SELECT user_id FROM notifications WHERE kind='agent-budget' ORDER BY user_id");
  expect(notifications.rows.map((row) => row.user_id)).toEqual([...Array(3).fill(user.id), ...Array(6).fill(owner)]);
});

it("lets each user file their own conversations in their own named folders", async () => {
  expect(folderName("  Month   end ")).toBe("Month end");
  expect(folderName("")).toEqual({ error: "Enter a folder name" });
  expect(folderName("x".repeat(61))).toEqual({ error: "Keep the folder name to 60 characters" });

  const tax = await createFolder("f1", "Tax");
  if ("error" in tax) throw new Error(tax.error);
  expect(await createFolder("f1", "tax")).toEqual({ error: 'You already have a folder named "tax"' }); // names are unique per user, any case
  const other = await createFolder("f2", "Tax"); // another user may use the same name
  if ("error" in other) throw new Error(other.error);
  expect((await listFolders("f1")).map((f) => f.name)).toEqual(["Tax"]);

  expect(await ensureThread("f1", "thread-fold0001", "Sales tax question", model, other.id)).toBe(false);
  expect(await ensureThread("f1", "thread-fold0001", "Sales tax question", model, tax.id)).toBe(true);
  expect((await listThreads("f1"))[0].folder).toBe(tax.id);
  expect(await ensureThread("f1", "thread-fold0001", "Follow-up", model, other.id)).toBe(true);
  expect((await listThreads("f1"))[0].folder).toBe(tax.id);
  await ensureThread("f2", "thread-fold0002", "Someone else's chat", model);
  expect(await moveThread("f1", "thread-fold0001", tax.id)).toBe(true);
  expect((await listThreads("f1"))[0].folder).toBe(tax.id);
  // Never into another user's folder, and never another user's conversation.
  expect(await moveThread("f1", "thread-fold0001", other.id)).toBe(false);
  expect(await moveThread("f1", "thread-fold0002", tax.id)).toBe(false);
  expect((await listThreads("f1"))[0].folder).toBe(tax.id);

  expect(await renameFolder("f1", tax.id, "Taxes")).toBe(true);
  expect(await renameFolder("f2", tax.id, "Stolen")).toBe(false);
  const audit = await createFolder("f1", "Audit");
  if ("error" in audit) throw new Error(audit.error);
  expect(await renameFolder("f1", audit.id, "TAXES")).toEqual({ error: 'You already have a folder named "TAXES"' });

  // Deleting a folder keeps its conversations; they return to the main list.
  expect(await deleteFolder("f2", tax.id)).toBe(false);
  expect(await deleteFolder("f1", tax.id)).toBe(true);
  expect((await listThreads("f1")).map((t) => [t.title, t.folder])).toEqual([["Sales tax question", null]]);
  expect(await moveThread("f1", "thread-fold0001", null)).toBe(true);
});
