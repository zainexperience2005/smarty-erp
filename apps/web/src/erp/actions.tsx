"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { EDITABLE, editTxnPath, newTxnPath } from "./lib/txn";
import type { Doc } from "./lib/types";
import { useMutate, useUI } from "./ui/feedback";
import { DeleteEntryForm, DocTitle, DocumentDetail, ReverseForm } from "./dialogs/document";

/**
 * Transaction actions any screen or dialog can call: open a transaction, start a new one on its
 * full-page form (optionally from a source document), edit, move it through the workflow, delete.
 */
export function useErpActions() {
  const { dialog, close, toast } = useUI();
  const router = useRouter();
  const mutate = useMutate();

  const view = useCallback((id: string) => dialog(<DocTitle id={id} />, <DocumentDetail id={id} />, { size: "lg" }), [dialog]);

  /** New transaction of `type`; `source` pre-fills it from the previous step (e.g. a bill for a payment). */
  const create = useCallback(
    (type: string, source?: string) => {
      close();
      router.push(newTxnPath(type, source));
    },
    [router, close],
  );

  const edit = useCallback(
    (d: Doc) => {
      if (!EDITABLE.includes(d.status)) {
        toast("Posted transactions can't be edited. Reverse it instead.", "error");
        return;
      }
      close();
      router.push(editTxnPath(d.type, d.id));
    },
    [router, close, toast],
  );

  const transition = useCallback(
    (d: Doc, next: string) => {
      if (next === "Reversed") dialog(`Reverse ${d.number}`, <ReverseForm doc={d} />, { size: "sm" });
      else
        mutate(
          { action: "transition", id: d.id, next },
          { success: { Submitted: "Submitted for approval", Approved: "Approved", Posted: "Posted to the ledger", Cancelled: "Transaction cancelled" }[next] },
        );
    },
    [dialog, mutate],
  );

  const deleteEntry = useCallback((d: Doc) => dialog("Delete entry", <DeleteEntryForm doc={d} />, { size: "sm" }), [dialog]);

  return { view, create, edit, transition, deleteEntry };
}
