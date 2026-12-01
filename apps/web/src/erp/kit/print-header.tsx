"use client";

import type { ReactNode } from "react";
import { useErp } from "../lib/api";
import { printedAt, usePrintContext } from "./print";

/**
 * Shown only on paper (CLAUDE.md Phase 11.3): company, title, the filters in use and who printed it
 * when. Rendered only while printing, so the screen never sees it. Page numbers come from `@page`.
 */
export function PrintHeader({ title, details }: { title: ReactNode; details?: ReactNode }) {
  const ctx = usePrintContext();
  const { S } = useErp();
  if (!ctx) return null;
  return (
    <header className="hidden border-b border-black pb-2 print:block" data-print-header>
      <p className="text-[10pt]">{S?.config.name || "Smarty ERP"}</p>
      <h1 className="text-[16pt] leading-tight font-bold">{title}</h1>
      {details && <div className="text-[9pt]">{details}</div>}
      {ctx.filters.length > 0 && <p className="text-[9pt]">{ctx.filters.join(" · ")}</p>}
      <p className="text-[8pt] text-neutral-600">
        Printed {printedAt(ctx.at)}
        {S?.currentUser.name ? ` by ${S.currentUser.name}` : ""}
      </p>
    </header>
  );
}

/** "Printed <date> by <user>" for blocks that carry their own heading (reports). */
export function PrintedBy() {
  const ctx = usePrintContext();
  const { S } = useErp();
  if (!ctx) return null;
  return (
    <p className="hidden print:block">
      Printed {printedAt(ctx.at)}
      {S?.currentUser.name ? ` by ${S.currentUser.name}` : ""}
    </p>
  );
}
