"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, FileText, Image as ImageIcon, Paperclip, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useErp, erpKey } from "../lib/api";
import { ATTACHMENT_ACCEPT, formatBytes, MAX_ATTACHMENTS_PER_DOCUMENT, type Attachment } from "../lib/attachments";
import { attachmentUrl, deleteAttachment, uploadAttachment } from "../lib/attachments-client";
import { useUI } from "../ui/feedback";

/**
 * QBO "Attachments" box on a transaction. With `document`, uploads attach straight to that saved
 * transaction. Without it (a new, unsaved form) files are uploaded unlinked and their ids are kept
 * in `pending`; the form sends them with the save so the engine links them.
 */
export function AttachmentsPanel({ document, pending = [], onPending, className }: { document?: string; pending?: string[]; onPending?: (ids: string[]) => void; className?: string }) {
  const { S } = useErp(["attachments"]);
  const qc = useQueryClient();
  const { toast } = useUI();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [over, setOver] = useState(false);
  const files = (S?.attachments ?? []).filter((a) => (document ? a.document === document : pending.includes(a.id)));
  const refresh = () => qc.invalidateQueries({ queryKey: erpKey("attachments") });
  const canDelete = (a: Attachment) => !!S && (a.uploader === S.currentUser.id || S.currentUser.isOwner);

  const upload = async (list: FileList | File[]) => {
    const chosen = [...list];
    if (!chosen.length) return;
    if (files.length + chosen.length > MAX_ATTACHMENTS_PER_DOCUMENT) {
      toast(`A transaction can have up to ${MAX_ATTACHMENTS_PER_DOCUMENT} attachments`, "error");
      return;
    }
    setBusy((n) => n + chosen.length);
    const added: string[] = [];
    for (const file of chosen) {
      try {
        added.push((await uploadAttachment(file, document)).id);
      } catch (e) {
        toast((e as Error).message, "error");
      } finally {
        setBusy((n) => n - 1);
      }
    }
    if (added.length) {
      if (!document) onPending?.([...pending, ...added]);
      await refresh();
      toast(added.length === 1 ? "File attached" : `${added.length} files attached`, "success");
    }
  };

  const remove = async (a: Attachment) => {
    try {
      await deleteAttachment(a.id);
      if (!document) onPending?.(pending.filter((id) => id !== a.id));
      await refresh();
      toast("Attachment deleted", "success");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <section className={cn("mt-6 flex flex-col gap-2", className)} aria-label="Attachments">
      <h2 className="text-base font-semibold">Attachments</h2>
      <div
        className={cn(
          "flex flex-col items-center gap-1 rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground transition-colors",
          over && "border-primary bg-primary/5",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void upload(e.dataTransfer.files);
        }}
      >
        <Paperclip className="size-4" aria-hidden />
        <span>
          Drag and drop or{" "}
          <button type="button" className="font-medium text-brand-dark hover:underline" onClick={() => input.current?.click()}>
            select files
          </button>
        </span>
        <span className="text-xs">PDF, JPEG, PNG, WEBP or HEIC · up to 4 MB each (large photos are shrunk)</span>
        <input
          ref={input}
          type="file"
          multiple
          accept={ATTACHMENT_ACCEPT}
          className="sr-only"
          aria-label="Attach files"
          onChange={(e) => {
            const list = e.target.files;
            if (list) void upload(list);
            e.target.value = "";
          }}
        />
        {busy > 0 && (
          <span role="status" className="text-xs text-foreground">
            <Upload className="mr-1 inline size-3" aria-hidden />
            Uploading {busy}…
          </span>
        )}
      </div>
      {files.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {files.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              {a.content_type === "application/pdf" ? <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              <a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium hover:underline">
                {a.name}
              </a>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatBytes(a.size)}</span>
              <Button variant="ghost" size="icon-sm" nativeButton={false} render={<a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer" aria-label={`Open ${a.name}`} />}>
                <ExternalLink aria-hidden />
              </Button>
              <Button variant="ghost" size="icon-sm" nativeButton={false} render={<a href={attachmentUrl(a.id, true)} aria-label={`Download ${a.name}`} />}>
                <Download aria-hidden />
              </Button>
              {canDelete(a) && (
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${a.name}`} onClick={() => remove(a)}>
                  <Trash2 aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
