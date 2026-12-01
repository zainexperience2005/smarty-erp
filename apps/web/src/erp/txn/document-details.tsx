"use client";

import { dueDateForTerm, isPaymentTerm, PAYMENT_TERMS } from "../lib/document-details";
import { SelectInput, TextAreaInput, TextInput } from "../kit/fields";

export function PaymentTermsFields({ date, terms, due, onTerms, onDue }: {
  date: string;
  terms: string;
  due: string;
  onTerms: (e: { target: { value: string } }) => void;
  onDue: (e: { target: { value: string } }) => void;
}) {
  const automatic = isPaymentTerm(terms);
  return (
    <>
      <SelectInput label="Payment terms" options={[["", "Custom due date"], ...PAYMENT_TERMS]} value={terms} onChange={onTerms} />
      <TextInput label="Due date" type="date" value={automatic ? dueDateForTerm(date, terms) ?? "" : due} onChange={onDue} readOnly={automatic} />
    </>
  );
}

export function DocumentNotes({ memo, onMemo, message, onMessage }: {
  memo: string;
  onMemo: (e: { target: { value: string } }) => void;
  message?: string;
  onMessage?: (e: { target: { value: string } }) => void;
}) {
  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2">
      <TextAreaInput label="Internal memo" value={memo} onChange={onMemo} />
      {onMessage && <TextAreaInput label="Message to customer" value={message ?? ""} onChange={onMessage} />}
    </div>
  );
}
