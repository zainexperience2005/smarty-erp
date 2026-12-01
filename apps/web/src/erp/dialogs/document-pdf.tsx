"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hasPdf, PDF_TITLES } from "../lib/document-pdf";
import type { Doc } from "../lib/types";
import { PdfLinks, PdfPreview } from "../kit/pdf-preview";
import { useUI } from "../ui/feedback";

/** QBO "Print or download" on a saved transaction form: preview the PDF, open it to print, or download it. */
export function PrintOrDownloadButton({ doc }: { doc: Doc }) {
  const { dialog } = useUI();
  if (!hasPdf(doc.type)) return null;
  const url = `/api/documents/${encodeURIComponent(doc.id)}/pdf`;
  const title = `${PDF_TITLES[doc.type]} ${doc.number}`;
  return (
    <Button
      variant="ghost"
      type="button"
      onClick={() =>
        dialog(
          `Print or download · ${title}`,
          <div className="flex flex-col gap-4">
            <PdfLinks url={url} />
            <PdfPreview url={url} title={`${title} PDF preview`} />
          </div>,
          { size: "lg" },
        )
      }
    >
      <Printer aria-hidden /> Print or download
    </Button>
  );
}
