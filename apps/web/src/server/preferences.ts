import "server-only";
import { z } from "zod";
import { getPool, transaction, type Queryable } from "./db";
import { SETUP_TASKS, type TaskPreferences } from "../erp/lib/tasks";

/** Per-user UI preferences, kept in the settings table as "prefs:<user id>". */
export type Preferences = TaskPreferences & { favouriteReports: string[]; dashboardWidgets?: string[] };

const EMPTY: Preferences = { favouriteReports: [], completedSetup: [], personalTasks: [] };
const key = (userId: string) => `prefs:${userId}`;

const taskAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("setup"), id: z.enum(SETUP_TASKS.map((task) => task.id)), completed: z.boolean() }),
  z.object({
    type: z.literal("add"),
    title: z.string().trim().min(1).max(160),
    due: z.union([z.iso.date(), z.literal("")]),
  }),
  z.object({ type: z.literal("complete"), id: z.uuid(), completed: z.boolean() }),
  z.object({ type: z.literal("remove"), id: z.uuid() }),
]);

async function readPreferences(db: Queryable, userId: string): Promise<Preferences> {
  const r = await db.query<{ data: Partial<Preferences> }>("SELECT data FROM settings WHERE id=$1", [key(userId)]);
  return { ...EMPTY, ...r.rows[0]?.data };
}

export function getPreferences(userId: string) {
  return readPreferences(getPool(), userId);
}

export async function savePreferences(userId: string, patch: Record<string, unknown>): Promise<Preferences> {
  const action = patch.taskAction === undefined ? undefined : taskAction.parse(patch.taskAction);
  return transaction(async (tx) => {
    const next = await readPreferences(tx, userId);
    if (patch.favouriteReports !== undefined) {
      if (!Array.isArray(patch.favouriteReports)) throw new Error("favouriteReports must be a list");
      next.favouriteReports = [...new Set(patch.favouriteReports.map(String).filter((s) => /^[a-z0-9-]{1,60}$/.test(s)))].slice(0, 50);
    }
    if (patch.dashboardWidgets !== undefined) {
      if (!Array.isArray(patch.dashboardWidgets)) throw new Error("dashboardWidgets must be a list");
      next.dashboardWidgets = [...new Set(patch.dashboardWidgets.map(String).filter((s) => /^[a-z-]{1,30}$/.test(s)))].slice(0, 12);
    }
    switch (action?.type) {
      case "setup":
        next.completedSetup = next.completedSetup.filter((id) => id !== action.id);
        if (action.completed) next.completedSetup.push(action.id);
        break;
      case "add":
        if (next.personalTasks.length >= 200) throw new Error("Remove an existing task before adding another");
        next.personalTasks = [...next.personalTasks, {
          id: crypto.randomUUID(), title: action.title, due: action.due, completed: false,
        }];
        break;
      case "complete":
        next.personalTasks = next.personalTasks.map((task) => task.id === action.id ? { ...task, completed: action.completed } : task);
        break;
      case "remove":
        next.personalTasks = next.personalTasks.filter((task) => task.id !== action.id);
        break;
    }
    await tx.query("INSERT INTO settings(id,data) VALUES($1,$2) ON CONFLICT (id) DO UPDATE SET data=excluded.data", [key(userId), JSON.stringify(next)]);
    return next;
  });
}
