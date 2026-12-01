"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { History, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { POSTABLE } from "../lib/format";
import { useApprovals } from "../lib/workflow";
import { SplitButton } from "./page-header";

export type SaveMode = "stay" | "close" | "new";

/** Save button wording for the current approval mode (CLAUDE.md §1: every screen works in both modes). */
export function saveLabels(type: string, approvals: boolean) {
  const verb = approvals ? "Save draft" : POSTABLE.includes(type) ? "Save & post" : "Save";
  return { stay: verb, close: `${verb} and close`, new: `${verb} and new` };
}

/** Warns before the tab is closed or reloaded while there are unsaved changes. */
export function useUnsavedChangesWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
}

/**
 * QBO-style full-page transaction form (CLAUDE.md Phase 0.5), used at /app/<type>/new and /app/<type>/<id>.
 * Covers the shell like QBO; header with history and ✕, scrolling body, sticky footer with Save split button.
 * The page owns the form state: it reports `dirty` and performs the save in `onSave` (return true on success).
 */
export function TransactionFormLayout({
  title,
  type,
  listPath,
  dirty,
  saving = false,
  onSave,
  onNew,
  onHistory,
  footerLeft,
  children,
}: {
  title: ReactNode;
  /** Document type (e.g. "Journal"), used for the button wording. */
  type: string;
  /** Where ✕ and "save and close" go. */
  listPath: string;
  dirty: boolean;
  saving?: boolean;
  onSave: (mode: SaveMode) => Promise<boolean>;
  /** Reset the form for "save and new". */
  onNew: () => void;
  onHistory?: () => void;
  /** Extra footer actions on the left, e.g. Print or download. */
  footerLeft?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const approvals = useApprovals();
  const labels = saveLabels(type, approvals);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useUnsavedChangesWarning(dirty);

  const leave = useCallback(() => router.push(listPath), [router, listPath]);
  const requestClose = useCallback(() => (dirty ? setConfirmLeave(true) : leave()), [dirty, leave]);

  const save = useCallback(
    async (mode: SaveMode) => {
      // Native validation first (required fields etc.).
      if (formRef.current && !formRef.current.reportValidity()) return;
      if (!(await onSave(mode))) return;
      if (mode === "close") leave();
      else if (mode === "new") onNew();
    },
    [onSave, onNew, leave],
  );

  // Esc closes (with the unsaved-changes check); Cmd/Ctrl+S saves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !confirmLeave && !document.querySelector("[role=dialog]:not([data-form-page])")) requestClose();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!saving) void save("stay");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose, save, saving, confirmLeave]);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="form-page-title" data-form-page className="fixed inset-0 z-40 flex flex-col bg-background">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3 md:px-5">
        {onHistory && (
          <Button variant="ghost" size="icon" onClick={onHistory} aria-label="History">
            <History aria-hidden />
          </Button>
        )}
        <h1 id="form-page-title" className="min-w-0 flex-1 truncate text-lg font-semibold">
          {title}
          {dirty && <span className="ml-2 align-middle text-xs font-normal text-muted-foreground">Unsaved changes</span>}
        </h1>
        <Button variant="ghost" size="icon" onClick={requestClose} aria-label="Close">
          <X aria-hidden />
        </Button>
      </div>

      <form
        ref={formRef}
        className="min-h-0 flex-1 overflow-y-auto"
        onSubmit={(e) => {
          e.preventDefault();
          void save("stay");
        }}
      >
        <div className="mx-auto w-full max-w-6xl p-4 md:p-6">
          <div className="rounded-xl border bg-card p-4 shadow-xs md:p-6">{children}</div>
        </div>
      </form>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-card px-3 py-2.5 md:px-5">
        <Button variant="ghost" onClick={requestClose}>
          Cancel
        </Button>
        <div className="flex flex-wrap items-center gap-2">{footerLeft}</div>
        <div className="ml-auto">
          <SplitButton
            label={saving ? "Saving…" : labels.close}
            disabled={saving}
            onClick={() => void save("close")}
            items={[
              { label: labels.stay, onSelect: () => void save("stay") },
              { label: labels.new, onSelect: () => void save("new") },
              { label: labels.close, onSelect: () => void save("close") },
            ]}
          />
        </div>
      </div>

      <AlertDialog open={confirmLeave} onOpenChange={setConfirmLeave}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>Your changes to this transaction will be lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={leave}>
              Leave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
