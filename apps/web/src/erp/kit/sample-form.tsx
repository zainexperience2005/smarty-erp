"use client";

import { printPage } from "./print";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { today } from "../lib/format";
import { useUI } from "../ui/feedback";
import { TransactionFormLayout, type SaveMode } from "./transaction-form";

type Values = { date: string; reference: string; account: string; amount: string; memo: string };
const blank = (): Values => ({ date: today(), reference: "", account: "5100", amount: "", memo: "" });

/**
 * Phase 0.5 demo of the full-page form kit (development only, nothing is stored).
 * Real forms (journal entry, expense, bill, invoice…) replace it in Phase 1.
 */
export function SampleForm({ id, listPath }: { id?: string; listPath: string }) {
  const { toast } = useUI();
  const [initial, setInitial] = useState<Values>(() => (id ? { ...blank(), reference: id.toUpperCase(), amount: "1250.00", memo: "Existing sample" } : blank()));
  const [v, setV] = useState<Values>(initial);
  const [saving, setSaving] = useState(false);
  const dirty = useMemo(() => JSON.stringify(v) !== JSON.stringify(initial), [v, initial]);
  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });

  const onSave = async (mode: SaveMode) => {
    setSaving(true);
    await new Promise((r) => setTimeout(r, 500)); // stands in for the server round trip
    setSaving(false);
    setInitial(v);
    toast(mode === "new" ? "Saved (demo). Starting a new one." : "Saved (demo — nothing was stored).");
    return true;
  };

  return (
    <TransactionFormLayout
      title={id ? `Sample ${id.toUpperCase()}` : "New sample transaction"}
      type="Journal"
      listPath={listPath}
      dirty={dirty}
      saving={saving}
      onSave={onSave}
      onNew={() => {
        const b = blank();
        setInitial(b);
        setV(b);
      }}
      onHistory={() => toast("History will list this transaction's audit trail.")}
      footerLeft={
        <>
          <Button variant="ghost" type="button" onClick={printPage}>
            Print or download
          </Button>
          <Button variant="ghost" type="button" disabled title="Recurring transactions arrive in Phase 4.3">
            Make recurring
          </Button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sf-date">Date</Label>
          <Input id="sf-date" type="date" value={v.date} onChange={set("date")} required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sf-ref">Reference no.</Label>
          <Input id="sf-ref" value={v.reference} onChange={set("reference")} placeholder="e.g. JE-1001" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sf-account">Account</Label>
          <NativeSelect id="sf-account" value={v.account} onChange={set("account")} className="w-full">
            <NativeSelectOption value="5000">5000 · Cost of sales</NativeSelectOption>
            <NativeSelectOption value="5100">5100 · Operating expenses</NativeSelectOption>
            <NativeSelectOption value="5200">5200 · Salaries</NativeSelectOption>
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sf-amount">Amount (PKR)</Label>
          <Input id="sf-amount" inputMode="decimal" value={v.amount} onChange={set("amount")} placeholder="0.00" pattern="\d+(\.\d{1,2})?" required className="text-right tabular-nums" />
        </div>
        <div className="flex flex-col gap-1.5 md:col-span-4">
          <Label htmlFor="sf-memo">Memo</Label>
          <Textarea id="sf-memo" value={v.memo} onChange={set("memo")} rows={3} />
        </div>
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        Demo only. Try editing a field, then ✕ or Esc (you&apos;ll be asked before losing changes), Cmd/Ctrl+S, and the Save ▾ menu.
      </p>
    </TransactionFormLayout>
  );
}
