import "server-only";
import { readResource } from "../erp/engine";
import type { ErpData } from "../../erp/lib/types";

type User = { id: string; name: string; email: string };

/** Datasets the assistant can read: the same ones a member's screens load (no audit log, no users). */
const RESOURCES = ["items", "documents", "ledger", "allocations", "budgets", "statements", "matches", "bankCategories", "reconciliations", "recurring", "periods", "attachments"] as const;

/**
 * The merged dataset (`S`) for one signed-in member, built through the engine's own read path so
 * the assistant sees exactly what the screens show. Loaded once per question.
 */
export async function loadErpData(user: User, { bankReview = false } = {}): Promise<ErpData> {
  const resources = bankReview ? [...RESOURCES, "bankRules" as const] : RESOURCES;
  const [core, ...rest] = await Promise.all([readResource("core", user), ...resources.map((r) => readResource(r, user))]);
  const data = Object.fromEntries(resources.map((r, i) => [r, rest[i]]));
  return {
    ...(core as object), bankRules: [], ...data, deletedDocuments: [], audit: [],
    leads: [], opportunities: [], customerAgreements: [], appointments: [], customReports: [], cashPlan: [],
  } as unknown as ErpData;
}
