"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useAction } from "../lib/api";
import { labelType } from "../lib/format";
import { editTxnPath } from "../lib/txn";
import { savedMessage, useApprovals } from "../lib/workflow";
import { useUI } from "../ui/feedback";
import type { SaveMode } from "../kit/transaction-form";

/**
 * Saves a full-page transaction form: runs create/edit, toasts the result and, for "save" (stay),
 * moves to the saved document's own URL. Returns the document id, or undefined when the save failed.
 */
export function useTxnSave(type: string) {
  const run = useAction();
  const { toast } = useUI();
  const router = useRouter();
  const approvals = useApprovals();
  return useCallback(
    async (body: Record<string, unknown>, mode: SaveMode): Promise<string | undefined> => {
      try {
        const r = await run<{ document: string }>(body);
        if (!r) return undefined;
        toast(approvals ? `${labelType(type)} saved as a draft` : savedMessage(type), "success");
        if (mode === "stay") router.replace(editTxnPath(type, r.document));
        return r.document;
      } catch (e) {
        toast((e as Error).message, "error");
        return undefined;
      }
    },
    [run, toast, router, approvals, type],
  );
}
