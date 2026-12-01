"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Doc } from "../lib/types";
import { DialogForm, TextInput } from "../kit/fields";
import { PdfLinks, PdfPreview } from "../kit/pdf-preview";
import { useUI } from "../ui/feedback";

function InvoiceReview({ doc, email }: { doc: Doc; email?: string | null }) {
  const { toast } = useUI();
  const sending = useRef(false);
  const [sentTo, setSentTo] = useState("");
  const url = "/api/invoices/" + encodeURIComponent(doc.id);
  return (
    <div className="flex flex-col gap-4">
      <PdfLinks url={url} />
      <PdfPreview url={url} title={`Invoice ${doc.number} PDF preview`} className="h-[45vh]" />
      {sentTo ? (
        <p role="status" className="text-sm">Invoice sent to {sentTo}.</p>
      ) : doc.status === "Posted" ? (
        <DialogForm columns={1} submitLabel="Send invoice" onSubmit={async ({ to }) => {
          if (sending.current) return;
          sending.current = true;
          try {
            const response = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ to }),
            });
            if (!response.ok) {
              const result = await response.json().catch(() => null);
              throw Error(result?.error ?? "Could not send the invoice");
            }
            setSentTo(to);
            toast("Invoice sent", "success");
          } catch (e) {
            toast((e as Error).message, "error");
          } finally {
            sending.current = false;
          }
        }}>
          <TextInput name="to" label="Send to" type="email" defaultValue={email ?? ""} required maxLength={254} />
        </DialogForm>
      ) : (
        <p className="text-sm text-muted-foreground">Post the invoice to enable sending.</p>
      )}
    </div>
  );
}

export function InvoiceReviewButton({ doc, email }: { doc: Doc; email?: string | null }) {
  const { dialog } = useUI();
  const label = doc.status === "Posted" ? "Review and send" : "Preview invoice";
  return (
    <Button variant="outline" type="button" onClick={() => dialog(`${label} · ${doc.number}`, <InvoiceReview doc={doc} email={email} />, { size: "lg" })}>
      {label}
    </Button>
  );
}
