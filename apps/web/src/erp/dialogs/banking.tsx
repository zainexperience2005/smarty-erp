"use client";

import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction, useErp } from "../lib/api";
import { download, fmt, money, parseCSV, today } from "../lib/format";
import { BANK_STATEMENT_COLUMNS, bankStatementCsv, formatStatementDate } from "../lib/bank-statement";
import { useErpActions } from "../actions";
import { useMutate, useUI } from "../ui/feedback";
import { DialogActions, FormField, SelectInput, TextAreaInput, TextInput } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";
import { Skeleton } from "@/components/ui/skeleton";

export const bankTemplate = () =>
  download(
    "Crossy-Bank-Import-Sample.csv",
    bankStatementCsv([
      { date: today(), description: "Office supplies", amount: -50_000 },
      { date: today(), description: "Revenue received", amount: 50_000 },
    ]),
    "text/csv",
  );

type CsvRow = ReturnType<typeof parseCSV>[number];

/** Upload a bank CSV: choose the account and file (or paste), check it, preview, then import. */
export function StatementImport({ bank: initialBank, initialCsv = "" }: { bank?: string; initialCsv?: string }) {
  const { S } = useErp(["statements"]);
  const { toast, close } = useUI();
  const run = useAction();
  const [csv, setCsv] = useState(initialCsv);
  const [bank, setBank] = useState(initialBank ?? "");
  const [preview, setPreview] = useState<CsvRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!S) return <Skeleton className="h-64" />;
  const pkrBanks = S.accounts.filter((a) => a.type === "Bank" && a.currency === "PKR");
  const chosen = bank || pkrBanks[0]?.id || "";

  if (preview)
    return (
      <>
        <p className="mb-3 text-sm">
          {preview.length} rows for <strong>{S.accounts.find((a) => a.id === chosen)?.name}</strong>. Importing does not change the ledger; you categorise or match each row next.
        </p>
        <SimpleTable
          dense
          className="max-h-[50vh] overflow-y-auto"
          cols={BANK_STATEMENT_COLUMNS.map((label, index) => index < 2 ? label : { label, align: "right" as const })}
          rows={preview.map((r) => [
            formatStatementDate(r.date), r.description,
            r.amount.startsWith("-") ? "" : r.amount,
            r.amount.startsWith("-") ? r.amount : "",
            r.balance ?? "",
          ])}
        />
        <div className="-mx-5 -mb-5 mt-5 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/40 px-5 py-3 sm:flex-row sm:justify-end">
          <Button variant="outline" size="lg" onClick={() => setPreview(null)}>
            Back
          </Button>
          <Button
            size="lg"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await run<{ imported: number; autoAdded: number }>({ action: "statement", bank: chosen, rows: preview });
                if (r) {
                  close();
                  toast(`${r.imported} bank lines imported` + (r.autoAdded ? `; ${r.autoAdded} categorised by your rules` : ""), "success");
                }
              } catch (err) {
                toast((err as Error).message, "error");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Importing…" : "Confirm import"}
          </Button>
        </div>
      </>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const rows = parseCSV(csv);
          if (!rows.length || rows.length > 500) throw Error("Import 1–500 rows");
          const seen = new Set<string>();
          for (const r of rows) {
            const cents = Math.round(Number(r.amount) * 100);
            const key = [r.date, r.reference, String(cents)].join("|");
            if (seen.has(key) || S.statements.some((s) => s.bank === chosen && s.date === r.date && s.reference === r.reference && s.amount === cents))
              throw Error("Duplicate row: " + r.reference);
            seen.add(key);
          }
          setPreview(rows);
        } catch (err) {
          toast((err as Error).message, "error");
        }
      }}
    >
      <div className="grid gap-4">
        <SelectInput label="Bank account (PKR)" options={pkrBanks.map((a) => [a.id, a.name] as [string, string])} value={chosen} onChange={(e) => setBank(e.target.value)} />
        <FormField label="CSV file" hint="Use the sample’s five columns with MM/DD/YY dates. The original date, reference, description and amount format is also supported. Up to 500 rows, 2 MB.">
          <Input
            type="file"
            accept=".csv,text/csv"
            className="h-9"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 2000000) {
                toast("The CSV must be under 2 MB", "error");
                return;
              }
              setCsv(await file.text());
            }}
          />
        </FormField>
        <TextAreaInput label="…or paste the CSV" rows={6} required placeholder={BANK_STATEMENT_COLUMNS.join(",")} value={csv} onChange={(e) => setCsv(e.target.value)} className="font-mono" />
        <Button type="button" variant="link" className="justify-self-start px-0" onClick={bankTemplate}>
          <Download aria-hidden /> Download a sample CSV
        </Button>
      </div>
      <DialogActions submitLabel={<><Upload aria-hidden /> Preview import</>} />
    </form>
  );
}

/** Categorise a bank line: creates (and, with approvals off, posts) a bank entry against the chosen account. */
export function CategorizeForm({ statementId }: { statementId: string }) {
  const { S } = useErp(["statements"]);
  const { view } = useErpActions();
  const run = useAction();
  const { toast } = useUI();
  const [busy, setBusy] = useState(false);
  if (!S) return <Skeleton className="h-48" />;
  const s = S.statements.find((z) => z.id === statementId);
  if (!s) return <p className="text-muted-foreground">Bank line not found.</p>;
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const r = await run<{ document: string }>({ action: "bankCategorize", statement: s.id, ...Object.fromEntries(new FormData(e.currentTarget)) });
          if (r) {
            view(r.document);
            toast(S.config.approvals ? "Draft bank entry created. Submit it for approval, then post." : "Bank entry posted to the ledger.", "success");
          }
        } catch (err) {
          toast((err as Error).message, "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="mb-4 rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
        <div className="font-medium">{s.reference}</div>
        {s.description && <div className="text-muted-foreground">{s.description}</div>}
        <div className="mt-1 tabular-nums">
          {s.date} · {s.amount < 0 ? "Spent " : "Received "}
          <strong>{money(Math.abs(s.amount))}</strong>
        </div>
      </div>
      <div className="grid gap-4">
        <SelectInput
          label="Category"
          name="account"
          required
          options={[["", "Choose an account"], ...S.accounts.filter((a) => a.active && a.type !== "Bank" && !["1100", "2000"].includes(a.id)).map((a) => [a.id, `${a.name} · ${a.type}`] as [string, string])]}
        />
        <TextInput label="Description" name="description" defaultValue={s.description || s.reference} required />
        <p className="text-xs text-muted-foreground">
          Choose what this money was for: an expense, revenue, capital or a liability. If the payment is already recorded (e.g. a bill payment), use Match instead to avoid
          counting it twice.
        </p>
      </div>
      <DialogActions busy={busy} submitLabel="Categorise" />
    </form>
  );
}

/** Match a bank line to an existing ledger line with the same account and amount. */
export function MatchForm({ statementId }: { statementId: string }) {
  const { S } = useErp(["statements", "ledger", "matches", "documents"]);
  const mutate = useMutate();
  if (!S) return <Skeleton className="h-48" />;
  const s = S.statements.find((z) => z.id === statementId);
  if (!s) return <p className="text-muted-foreground">Bank line not found.</p>;
  const ls = S.ledger.filter((l) => l.account === s.bank && l.debit - l.credit === s.amount && !S.matches.some((m) => m.ledger === l.id));
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        <strong>{s.reference}</strong> · {s.date} · <span className="tabular-nums">{money(s.amount)}</span>
      </p>
      <SimpleTable
        cols={["Ledger date", "Transaction", { label: "Amount", align: "right" }, { label: "", align: "right" }]}
        rows={ls.map((l) => [
          l.date,
          S.documents.find((d) => d.id === l.document)?.number ?? "",
          fmt(l.debit - l.credit),
          <Button key="m" size="sm" onClick={() => mutate({ action: "match", statement: s.id, ledger: l.id }, { success: "Bank line matched" })}>
            Match
          </Button>,
        ])}
        empty="No unmatched ledger entries in this account have the same amount."
      />
    </div>
  );
}
