"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Progress } from "@/components/ui/progress";
import { postAction, useAction } from "../lib/api";
import { today } from "../lib/format";
import { useMutate, useUI } from "../ui/feedback";
import { DialogActions } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";

const DEMO_LABELS = [
  "Opening funds and fictional customers and suppliers",
  "Linked PKR purchase cycle",
  "Linked sales and receipts",
  "Expenses, journal entries and budgets",
  "USD purchase cycle",
  "Bank statement matches and balance check",
];

/** Loads the labelled DEMO- dataset in 6 resumable steps. */
export function DemoDataForm({ fresh = false }: { fresh?: boolean }) {
  const qc = useQueryClient();
  const { toast } = useUI();
  const [state, setState] = useState<{ busy: boolean; progress: string; done: boolean; group: number }>({ busy: false, progress: "", done: false, group: -1 });
  const load = async () => {
    setState((s) => ({ ...s, busy: true }));
    try {
      for (let group = 0; group < 6; group++) {
        setState((s) => ({ ...s, group, progress: `${group + 1}/6 · ${DEMO_LABELS[group]}` }));
        await postAction({ action: "demoStep", group, date: today() });
      }
      await qc.invalidateQueries({ queryKey: ["erp"] });
      setState({ busy: false, progress: "", done: true, group: 6 });
      toast("Demo data loaded across all apps", "success");
    } catch (e) {
      setState((s) => ({ ...s, busy: false, progress: `${(e as Error).message} — try again to resume.` }));
    }
  };
  return (
    <>
      <div className="flex flex-col gap-2 text-sm">
        <p>
          {fresh ? "Generates a new set of fictional " : "Adds fictional "}<strong>DEMO-</strong> records across the ERP. Your own entries stay as they are. Demo balances are included in reports until you remove the demo data.
        </p>
        <p className="text-muted-foreground">
          Includes demo customers and suppliers, separate test bank accounts, opening funds, linked purchases and sales, part payments, drafts, expenses, journal entries,
          budgets and bank matches. Loading is repeat-safe: resuming never duplicates records.
        </p>
      </div>
      {(state.busy || state.done || state.progress) && (
        <div className="mt-4 flex flex-col gap-2">
          <Progress value={(Math.max(0, state.group) / 6) * 100} aria-label="Loading demo data" />
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {state.done ? "Demo data loaded. All demo ledger entries balance." : state.progress}
          </p>
        </div>
      )}
      <DialogActions cancelLabel="Close" busy={state.busy} disabled={state.done} busyLabel="Loading…" submitLabel={state.done ? "Loaded" : fresh ? "Generate demo data" : "Load demo data"} onSubmit={load} />
    </>
  );
}

/** Runs a preview action and shows the record counts it would affect. */
function usePreview(action: "demoCleanupPreview" | "purchaseJVResetPreview") {
  const [result, setResult] = useState<{ counts: Record<string, number>; preservedDocuments: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    postAction({ action })
      .then((r) => live && setResult(r))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [action]);
  return { result, error };
}

function Counts({ result }: { result: { counts: Record<string, number> } | null }) {
  return <SimpleTable dense loading={!result} cols={["Record type", { label: "Count", align: "right" }]} rows={Object.entries(result?.counts ?? {}).map(([k, v]) => [k.replaceAll("_", " "), v])} />;
}

function ArchiveAction({
  preview,
  action,
  intro,
  label,
  success,
  destructive,
}: {
  preview: "demoCleanupPreview" | "purchaseJVResetPreview";
  action: string;
  intro: ReactNode;
  label: string;
  success: string;
  destructive?: boolean;
}) {
  const { result, error } = usePreview(preview);
  const run = useAction();
  const { close, toast } = useUI();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (error) return <p className="text-destructive">{error}</p>;
  return (
    <>
      <div className="mb-4 flex flex-col gap-2 text-sm">{intro}</div>
      <Counts result={result} />
      {result && <p className="mt-3 text-sm font-medium">{result.preservedDocuments} other transactions will remain.</p>}
      <DialogActions
        destructive={destructive}
        cancelLabel="Keep everything"
        busy={busy}
        disabled={!result}
        busyLabel="Working…"
        submitLabel={label}
        onSubmit={async () => {
          setBusy(true);
          try {
            await run({ action });
            close();
            router.push("/app/homepage");
            toast(success, "success");
          } catch (e) {
            toast((e as Error).message, "error");
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

export function DemoCleanupForm() {
  return (
    <ArchiveAction
      preview="demoCleanupPreview"
      action="demoCleanup"
      label="Remove demo data"
      success="Demo data removed. Your own entries are unchanged."
      intro={<p>Removes only the labelled demo dataset from lists, reports and balances. Your other entries and settings stay. A recoverable archive and the audit history are kept.</p>}
    />
  );
}

export function PurchaseJVResetForm() {
  return (
    <ArchiveAction
      preview="purchaseJVResetPreview"
      action="purchaseJVReset"
      destructive
      label="Clear purchase and journal entries"
      success="Purchase cycle and journal entries cleared. A recovery archive is kept."
      intro={
        <>
          <p>
            Testing reset: removes every supplier quotation, purchase order, item receipt, bill, bill payment, supplier credit and journal entry, including posted ones and their
            ledger effects.
          </p>
          <p className="text-muted-foreground">
            Sales, other transaction types, customers, suppliers, bank lines and settings stay. Related matches and allocations are cleared. A recoverable archive and the
            audit history are kept.
          </p>
        </>
      }
    />
  );
}

/** Confirm, then run one action (restore archives). */
export function ConfirmAction({ text, action, label, success, destructive }: { text: ReactNode; action: Record<string, unknown>; label: string; success: string; destructive?: boolean }) {
  const mutate = useMutate();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="flex flex-col gap-2 text-sm">{text}</div>
      <DialogActions
        destructive={destructive}
        busy={busy}
        submitLabel={label}
        busyLabel="Working…"
        onSubmit={async () => {
          setBusy(true);
          await mutate(action, { success });
          setBusy(false);
        }}
      />
    </>
  );
}
