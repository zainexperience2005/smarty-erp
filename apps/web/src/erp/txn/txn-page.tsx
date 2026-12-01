"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useErp } from "../lib/api";
import { labelType } from "../lib/format";
import { EDITABLE } from "../lib/txn";
import type { Doc, ErpData, Resource } from "../lib/types";
import { DocumentDetail } from "../dialogs/document";

/** Full-screen surface shared by the loading state, the read-only view and "not found". */
function Surface({ title, listPath, children }: { title: ReactNode; listPath: string; children: ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("[role=dialog]:not([data-form-page])") && router.push(listPath);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, listPath]);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="form-page-title" data-form-page className="fixed inset-0 z-40 flex flex-col bg-background">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3 md:px-5">
        <h1 id="form-page-title" className="min-w-0 flex-1 truncate text-lg font-semibold">
          {title}
        </h1>
        <Button variant="ghost" size="icon" onClick={() => router.push(listPath)} aria-label="Close">
          <X aria-hidden />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-5xl p-4 md:p-6">
          <div className="rounded-xl border bg-card p-5 shadow-xs">{children}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * Loads what a transaction form needs, then renders the form (new or editable document) or, for a posted /
 * reversed / cancelled document or someone else's, the read-only transaction view with its actions.
 */
export function TxnPage({
  id,
  type,
  listPath,
  resources = ["documents", "ledger", "allocations"],
  form,
}: {
  id?: string;
  /** Expected document type (a wrong type in the URL still shows the document). */
  type: string;
  listPath: string;
  resources?: Resource[];
  form: (S: ErpData, editing?: Doc) => ReactNode;
}) {
  const { S, error } = useErp(resources);
  if (error && !S)
    return (
      <Surface title="Couldn't load this transaction" listPath={listPath}>
        <p className="text-muted-foreground">{error.message}</p>
        <Button className="mt-4" onClick={() => window.location.reload()}>
          Retry
        </Button>
      </Surface>
    );
  if (!S)
    return (
      <Surface title={<Skeleton className="h-6 w-48" />} listPath={listPath}>
        <div className="grid gap-4 md:grid-cols-4" aria-busy="true" aria-label="Loading">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-9" />
            </div>
          ))}
          <Skeleton className="h-28 md:col-span-4" />
        </div>
      </Surface>
    );
  if (!id) return <>{form(S)}</>;
  const d = S.documents.find((z) => z.id === id);
  if (!d)
    return (
      <Surface title="Transaction not found" listPath={listPath}>
        <p className="text-muted-foreground">It may have been deleted, or the link is wrong.</p>
      </Surface>
    );
  const mine = d.creator === (S.currentUser?.id || S.config.owner);
  if (d.type === type && EDITABLE.includes(d.status) && mine) return <>{form(S, d)}</>;
  return (
    <Surface title={`${labelType(d.type)} ${d.number}`} listPath={listPath}>
      <DocumentDetail id={d.id} />
    </Surface>
  );
}
