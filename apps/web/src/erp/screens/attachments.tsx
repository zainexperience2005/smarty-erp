"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, FileText, Image as ImageIcon, Receipt, Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, FilterBar, PageHeader, kitColumns, useDataTable, printPage } from "../kit";
import { DialogForm, SelectInput, type Option } from "../kit/fields";
import { erpKey } from "../lib/api";
import { ATTACHMENT_ACCEPT, formatBytes, type Attachment } from "../lib/attachments";
import { attachmentUrl, deleteAttachment, uploadAttachment } from "../lib/attachments-client";
import { labelType } from "../lib/format";
import { newTxnPath } from "../lib/txn";
import type { ErpData } from "../lib/types";
import { useErpActions } from "../actions";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const ACCOUNTING = { label: "Accounting", href: "/app/banking" };

function LinkForm({ S, a }: { S: Pick<ErpData, "documents">; a: Attachment }) {
  const mutate = useMutate();
  const docs = S.documents.filter((d) => d.status !== "Deleted").slice(0, 400);
  return (
    <DialogForm columns={1} submitLabel="Attach" onSubmit={(v) => mutate({ action: "linkAttachment", id: a.id, document: v.document }, { success: `${a.name} attached` })}>
      <SelectInput
        label="Transaction"
        name="document"
        required
        defaultValue={a.document ?? ""}
        options={[["", "Choose a transaction"], ...docs.map((d): Option => [d.id, `${d.number} · ${labelType(d.type)} · ${d.date} · ${(d.amount / 100).toFixed(2)} ${d.currency}`])]}
      />
    </DialogForm>
  );
}

export function AttachmentsScreen() {
  return <WithData resources={["attachments", "documents"]}>{(S) => <Attachments S={S} />}</WithData>;
}

const docNumber = (S: Pick<ErpData, "documents">, id: string | null) => (id ? (S.documents.find((d) => d.id === id)?.number ?? "Transaction") : "");
const canChange = (S: Pick<ErpData, "currentUser">, a: Attachment) => a.uploader === S.currentUser.id || S.currentUser.isOwner;

type Row = { a: Attachment; name: string; size: number; uploaded: string; by: string; linked: string };

function Attachments({ S }: { S: ErpData }) {
  const router = useRouter();
  const qc = useQueryClient();
  const mutate = useMutate();
  const { dialog, toast } = useUI();
  const { view } = useErpActions();
  const input = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"review" | "reviewed" | "all">("review");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(0);
  const refresh = () => qc.invalidateQueries({ queryKey: erpKey("attachments") });
  const unlinked = S.attachments.filter((a) => !a.document).length;

  const upload = async (list: FileList) => {
    const files = [...list];
    setBusy(files.length);
    let ok = 0;
    for (const f of files) {
      try {
        await uploadAttachment(f);
        ok++;
      } catch (e) {
        toast((e as Error).message, "error");
      } finally {
        setBusy((n) => n - 1);
      }
    }
    if (ok) {
      await refresh();
      setTab("review");
      toast(ok === 1 ? "Receipt uploaded" : `${ok} receipts uploaded`, "success");
    }
  };
  const remove = useCallback(
    async (a: Attachment) => {
      try {
        await deleteAttachment(a.id);
        await qc.invalidateQueries({ queryKey: erpKey("attachments") });
        toast("File deleted", "success");
      } catch (e) {
        toast((e as Error).message, "error");
      }
    },
    [qc, toast],
  );

  const rows = useMemo<Row[]>(() => {
    const query = q.trim().toLowerCase();
    return S.attachments
      .filter((a) => (tab === "all" || (tab === "review") === !a.document) && (!query || `${a.name} ${docNumber(S, a.document)}`.toLowerCase().includes(query)))
      .map((a) => ({
        a,
        name: a.name,
        size: a.size,
        uploaded: a.created.slice(0, 10),
        by: a.uploader === S.currentUser.id ? "You" : "Team member",
        linked: docNumber(S, a.document),
      }));
  }, [S, tab, q]);

  const columns = useMemo(() => {
    const col = kitColumns<Row>();
    return [
      col.accessor("name", {
        header: "File",
        meta: { label: "File" },
        cell: ({ row }) => {
          const a = row.original.a;
          return (
            <a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer" className="inline-flex max-w-72 items-center gap-2 font-medium hover:underline">
              {a.content_type === "application/pdf" ? <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <ImageIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              <span className="truncate">{a.name}</span>
            </a>
          );
        },
      }),
      col.accessor("size", { header: "Size", sortFn: "basic", meta: { align: "right", label: "Size" }, cell: (c) => <span className="tabular-nums">{formatBytes(c.getValue())}</span> }),
      col.accessor("uploaded", { header: "Uploaded", sortFn: "text", meta: { label: "Uploaded" } }),
      col.accessor("by", { header: "By", meta: { label: "By" } }),
      col.accessor("linked", {
        header: "Transaction",
        meta: { label: "Transaction" },
        cell: ({ row }) =>
          row.original.a.document ? (
            <button type="button" className="text-brand-dark hover:underline" onClick={() => view(row.original.a.document!)}>
              {row.original.linked}
            </button>
          ) : (
            <span className="text-muted-foreground">Not attached</span>
          ),
      }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const a = row.original.a;
          return (
            <span className="inline-flex items-center gap-0.5">
              {a.document ? (
                <Button variant="ghost" size="sm" className="text-brand-dark" onClick={() => view(a.document!)}>
                  View
                </Button>
              ) : (
                <Button size="sm" onClick={() => router.push(`${newTxnPath("Expense")}?attachment=${encodeURIComponent(a.id)}`)}>
                  Create expense
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${a.name}`} />}>
                  <ChevronDown aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  {canChange(S, a) && <DropdownMenuItem onClick={() => dialog(a.document ? "Move to another transaction" : "Attach to a transaction", <LinkForm S={S} a={a} />, { size: "md" })}>{a.document ? "Move to another transaction" : "Attach to a transaction"}</DropdownMenuItem>}
                  {canChange(S, a) && a.document && <DropdownMenuItem onClick={() => mutate({ action: "unlinkAttachment", id: a.id }, { success: "Moved back to For review" })}>Detach</DropdownMenuItem>}
                  <DropdownMenuItem render={<a href={attachmentUrl(a.id, true)} />}>Download</DropdownMenuItem>
                  {canChange(S, a) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => remove(a)}>
                        Delete
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          );
        },
      }),
    ];
  }, [S, dialog, mutate, remove, router, view]);
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.a.id, pageSize: 50 });
  const [layout, setLayout] = useState<"cards" | "table">("cards");

  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[ACCOUNTING, { label: "Receipts & attachments" }]}
        title="Receipts & attachments"
        description="Upload receipts, then create an expense from each one or attach it to a transaction you already recorded."
        primary={
          <Button size="lg" disabled={busy > 0} onClick={() => input.current?.click()}>
            <Upload aria-hidden /> {busy > 0 ? `Uploading ${busy}…` : "Upload receipts"}
          </Button>
        }
      />
      <input
        ref={input}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        className="sr-only"
        aria-label="Upload receipts"
        onChange={(e) => {
          if (e.target.files) void upload(e.target.files);
          e.target.value = "";
        }}
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList variant="line">
          <TabsTrigger value="review">For review ({unlinked})</TabsTrigger>
          <TabsTrigger value="reviewed">Reviewed ({S.attachments.length - unlinked})</TabsTrigger>
          <TabsTrigger value="all">All</TabsTrigger>
        </TabsList>
      </Tabs>
      <FilterBar onPrint={printPage}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search files" placeholder="Search files" value={q} onChange={(e) => setQ(e.target.value)} className="w-44 pl-8 sm:w-56" />
        </div>
      </FilterBar>
      <div className="flex justify-end" data-print="hide">
        <div className="inline-flex rounded-lg border bg-card p-0.5 shadow-xs" role="radiogroup" aria-label="View">
          {(["cards", "table"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={layout === v}
              onClick={() => setLayout(v)}
              className={"rounded-md px-3 py-1 text-xs font-semibold transition-colors " + (layout === v ? "bg-accent text-primary" : "text-muted-foreground hover:text-foreground")}
            >
              {v === "cards" ? "Cards" : "Table"}
            </button>
          ))}
        </div>
      </div>
      {layout === "cards" && rows.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map(({ a, linked, uploaded, size }) => (
            <div key={a.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-card transition-shadow hover:shadow-md">
              <a href={attachmentUrl(a.id)} target="_blank" rel="noreferrer" className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-4 outline-none hover:border-primary/30 focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                    {a.content_type === "application/pdf" ? <FileText className="size-3.5" aria-hidden /> : <ImageIcon className="size-3.5" aria-hidden />}
                    {a.content_type === "application/pdf" ? "PDF" : "IMAGE"} · {formatBytes(size)}
                  </span>
                  <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + (a.document ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}>{a.document ? "Linked" : "For review"}</span>
                </span>
                <span className="truncate text-base font-semibold">{a.name}</span>
                <span className="text-xs text-muted-foreground">Uploaded {uploaded}</span>
              </a>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate text-muted-foreground">{a.document ? `Linked to ${linked}` : "Not attached yet"}</span>
                {a.document ? (
                  <button type="button" className="shrink-0 font-medium text-primary hover:underline" onClick={() => view(a.document!)}>
                    View
                  </button>
                ) : (
                  <button type="button" className="shrink-0 font-medium text-primary hover:underline" onClick={() => router.push(`${newTxnPath("Expense")}?attachment=${encodeURIComponent(a.id)}`)}>
                    Create expense
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
      <DataTable
        table={table}
        empty={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Receipt />
              </EmptyMedia>
              <EmptyTitle>{tab === "review" ? "No receipts to review" : "Nothing here yet"}</EmptyTitle>
              <EmptyDescription>Upload photos or PDFs of receipts and bills. Files attached on a transaction form also appear here.</EmptyDescription>
            </EmptyHeader>
            <Button onClick={() => input.current?.click()}>
              <Upload aria-hidden /> Upload receipts
            </Button>
          </Empty>
        }
      />
      )}
    </ScreenFrame>
  );
}
