"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { jvMinor, money, today } from "../lib/format";
import { newTxnPath } from "../lib/txn";
import type { Doc, ErpData } from "../lib/types";
import { useApprovals } from "../lib/workflow";
import { useUI } from "../ui/feedback";
import { InfoNote, TextAreaInput, TextInput } from "../kit/fields";
import { TransactionFormLayout, type SaveMode } from "../kit/transaction-form";
import { MakeRecurringButton } from "../screens/recurring";
import { DocumentNotes } from "./document-details";
import { AttachmentsPanel } from "./attachments-panel";
import { ProjectSelect } from "./project-select";
import { TxnPage } from "./txn-page";
import { useTxnSave } from "./use-txn-save";
import { readDraft } from "../assistant/drafts";

type Line = { account: string; memo: string; debit: string; credit: string };
const blankLine = (): Line => ({ account: "", memo: "", debit: "", credit: "" });
const isBlank = (l: Line) => !l.account && !l.debit && !l.credit && !l.memo;

/** /app/journalentry/new and /app/journalentry/<id> (CLAUDE.md §4: "JV" is called Journal entry in the UI). */
export function JournalEntryPage({ id, listPath }: { id?: string; listPath: string }) {
  const draftId = useSearchParams().get("draft");
  return <TxnPage id={id} type="Journal" listPath={listPath} resources={["documents", "projects"]} form={(S, editing) => <JournalEntryForm key={draftId} S={S} editing={editing} draftId={id ? null : draftId} listPath={listPath} />} />;
}

function JournalEntryForm({ S, editing, draftId, listPath }: { S: ErpData; editing?: Doc; draftId: string | null; listPath: string }) {
  const router = useRouter();
  const approvals = useApprovals();
  const { toast } = useUI();
  const save = useTxnSave("Journal");
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<string[]>([]);

  const start = () => ({
    head: {
      date: editing?.date ?? today(),
      reference: editing?.data.reference ?? "",
      description: editing?.data.description ?? "",
      memo: editing?.data.memo ?? "",
      game: editing?.data.game ?? "",
      department: editing?.data.department ?? "",
    },
    lines: editing?.data.lines?.length
      ? editing.data.lines.map((l) => ({ account: l.account, memo: l.memo ?? "", debit: l.debit === "0" ? "" : (l.debit ?? ""), credit: l.credit === "0" ? "" : (l.credit ?? "") }))
      : [blankLine(), blankLine(), blankLine(), blankLine()],
  });
  const [initial, setInitial] = useState(() => {
    const base = start();
    const draft = readDraft(draftId, "journal");
    if (!draft) return base;
    const { lines, ...head } = draft.fields;
    return { head: { ...base.head, ...head }, lines };
  });
  const [head, setHead] = useState(initial.head);
  const [lines, setLines] = useState<Line[]>(initial.lines);
  const dirty = JSON.stringify({ head, lines }) !== JSON.stringify(initial);

  const accounts = S.accounts.filter((a) => (a.active || lines.some((l) => l.account === a.id)) && !["1100", "2000"].includes(a.id));
  const update = (i: number, k: keyof Line, value: string) =>
    setLines((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l;
        const next = { ...l, [k]: value };
        // One side per line, like QBO: typing a debit clears the credit and vice versa.
        if (k === "debit" && value) next.credit = "";
        if (k === "credit" && value) next.debit = "";
        return next;
      }),
    );

  const totals = useMemo(() => {
    try {
      return { dr: lines.reduce((s, l) => s + jvMinor(l.debit), 0), cr: lines.reduce((s, l) => s + jvMinor(l.credit), 0), error: "" };
    } catch (e) {
      return { dr: 0, cr: 0, error: (e as Error).message };
    }
  }, [lines]);
  const balanced = !totals.error && totals.dr === totals.cr && totals.dr > 0;

  const onSave = async (mode: SaveMode) => {
    const used = lines.filter((l) => !isBlank(l));
    try {
      let dr = 0;
      let cr = 0;
      for (const l of used) {
        const d = jvMinor(l.debit);
        const c = jvMinor(l.credit);
        if (!l.account || (!d && !c) || (d && c)) throw Error("Select an account and enter either a debit or credit on every line");
        dr += d;
        cr += c;
      }
      if (used.length < 2) throw Error("A journal entry needs at least two lines");
      if (dr !== cr || !dr) throw Error("Total debits must equal total credits");
      setSaving(true);
      const doc = await save(
        {
          action: editing ? "edit" : "create",
          ...(editing ? { id: editing.id } : {}),
          type: "Journal",
          currency: "PKR",
          rate: "1",
          amount: (dr / 100).toFixed(2),
          ...head,
          lines: used.map((l) => ({ ...l, debit: l.debit || "0", credit: l.credit || "0" })),
          ...(!editing && pending.length ? { attachments: pending } : {}),
        },
        mode,
      );
      setSaving(false);
      if (doc) setInitial({ head, lines });
      return !!doc;
    } catch (err) {
      toast((err as Error).message, "error");
      return false;
    }
  };

  return (
    <TransactionFormLayout
      title={editing ? `Journal entry ${editing.number}` : "Journal entry"}
      type="Journal"
      listPath={listPath}
      dirty={dirty}
      saving={saving}
      onSave={onSave}
      footerLeft={editing && !dirty ? <MakeRecurringButton S={S} doc={editing} /> : undefined}
      onNew={() => {
        if (editing) router.push(newTxnPath("Journal"));
        const fresh = { head: { date: today(), reference: "", description: "", memo: "", game: "", department: "" }, lines: [blankLine(), blankLine(), blankLine(), blankLine()] };
        setInitial(fresh);
        setPending([]);
        setHead(fresh.head);
        setLines(fresh.lines);
      }}
    >
      {editing && (
        <InfoNote className="mb-5">
          {approvals ? "Saving resets this entry to Draft; it needs approval again." : "Saving re-checks this entry and posts it again."}
        </InfoNote>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <TextInput label="Journal date" type="date" value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} required />
        <TextInput label="Journal no. / reference" value={head.reference} onChange={(e) => setHead({ ...head, reference: e.target.value })} placeholder="Optional" />
        <ProjectSelect label="Project" projects={S.projects} value={head.game} onChange={(e) => setHead({ ...head, game: e.target.value })} />
        <TextInput label="Department" value={head.department} onChange={(e) => setHead({ ...head, department: e.target.value })} placeholder="Optional" />
      </div>

      <div className="mt-6 overflow-x-auto rounded-lg border">
        <Table className="min-w-[720px]">
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="w-10 text-xs font-semibold text-muted-foreground">#</TableHead>
              <TableHead className="w-[32%] text-xs font-semibold text-muted-foreground">Account</TableHead>
              <TableHead className="w-36 text-right text-xs font-semibold text-muted-foreground">Debits (PKR)</TableHead>
              <TableHead className="w-36 text-right text-xs font-semibold text-muted-foreground">Credits (PKR)</TableHead>
              <TableHead className="text-xs font-semibold text-muted-foreground">Description</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Remove</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l, i) => (
              <TableRow key={i} className="hover:bg-transparent">
                <TableCell className="text-muted-foreground tabular-nums">{i + 1}</TableCell>
                <TableCell className="py-1.5">
                  <NativeSelect aria-label={`Account, line ${i + 1}`} value={l.account} onChange={(e) => update(i, "account", e.target.value)} className="w-full [&_select]:h-9">
                    <NativeSelectOption value="">Choose an account</NativeSelectOption>
                    {accounts.map((a) => (
                      <NativeSelectOption key={a.id} value={a.id}>
                        {a.id} · {a.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </TableCell>
                <TableCell className="py-1.5">
                  <Input aria-label={`Debit, line ${i + 1}`} inputMode="decimal" value={l.debit} onChange={(e) => update(i, "debit", e.target.value)} className="h-9 text-right tabular-nums" />
                </TableCell>
                <TableCell className="py-1.5">
                  <Input aria-label={`Credit, line ${i + 1}`} inputMode="decimal" value={l.credit} onChange={(e) => update(i, "credit", e.target.value)} className="h-9 text-right tabular-nums" />
                </TableCell>
                <TableCell className="py-1.5">
                  <Input aria-label={`Description, line ${i + 1}`} value={l.memo} onChange={(e) => update(i, "memo", e.target.value)} className="h-9" />
                </TableCell>
                <TableCell className="py-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove line ${i + 1}`}
                    onClick={() => (lines.length > 2 ? setLines(lines.filter((_, j) => j !== i)) : toast("A journal entry needs at least two lines", "error"))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={2} className="text-right font-semibold">
                Total
              </TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{money(totals.dr)}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{money(totals.cr)}</TableCell>
              <TableCell colSpan={2} aria-live="polite">
                {totals.error ? (
                  <span className="text-destructive">{totals.error}</span>
                ) : totals.dr || totals.cr ? (
                  <span className={cn("font-medium", balanced ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
                    {balanced ? "Balanced" : `Out of balance by ${money(Math.abs(totals.dr - totals.cr))}`}
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => setLines([...lines, blankLine(), blankLine()])}>
          <Plus aria-hidden /> Add lines
        </Button>
        <Button type="button" variant="ghost" onClick={() => setLines([blankLine(), blankLine(), blankLine(), blankLine()])}>
          Clear all lines
        </Button>
      </div>

      <TextAreaInput
        className="mt-6 max-w-2xl"
        label="Memo (reason for the entry)"
        value={head.description}
        onChange={(e) => setHead({ ...head, description: e.target.value })}
        placeholder="Explain the adjustment"
        required
        hint={`Use one side per line, in PKR. For a bank transfer, debit the receiving bank and credit the paying bank. Customer and supplier control accounts are handled by their own transactions. ${approvals ? "Saving creates a draft; approval and posting are separate steps." : "Saving posts the entry to the ledger."}`}
      />
      <DocumentNotes memo={head.memo} onMemo={(e) => setHead({ ...head, memo: e.target.value })} />
      <AttachmentsPanel document={editing?.id} pending={pending} onPending={setPending} />
    </TransactionFormLayout>
  );
}
