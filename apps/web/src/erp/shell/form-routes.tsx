"use client";

import type { ComponentType } from "react";
import { SampleForm } from "../kit/sample-form";
import { TXNS } from "../lib/txn";
import { docFormPage } from "../txn/doc-form";
import { JournalEntryPage } from "../txn/journal-entry";

/**
 * Full-page transaction forms (CLAUDE.md Phase 0.5): /app/<slug>/new and /app/<slug>/<id>.
 * Every transaction type in TXNS (lib/txn.ts) has one; ?source=<id> starts it from a previous step.
 */
export type FormRoute = {
  slug: string;
  title: string;
  /** List page that ✕ and "save and close" return to. */
  listPath: string;
  component: ComponentType<{ id?: string; listPath: string }>;
  /** Only available in development (demo forms). */
  devOnly?: boolean;
};

export const FORM_ROUTES: FormRoute[] = [
  ...TXNS.map((t) => ({ slug: t.slug, title: t.label, listPath: t.list, component: t.type === "Journal" ? JournalEntryPage : docFormPage(t.type) })),
  { slug: "sample", title: "Sample transaction", listPath: "/app/dev/kit", component: SampleForm, devOnly: true },
];

/** "/app/sample/new" → { form, id: undefined }; "/app/sample/abc" → { form, id: "abc" }. */
export function formForPath(pathname: string): { form: FormRoute; id?: string } | undefined {
  const m = pathname.match(/^\/app\/([^/]+)\/([^/]+)\/?$/);
  if (!m) return undefined;
  const form = FORM_ROUTES.find((f) => f.slug === m[1] && (!f.devOnly || process.env.NODE_ENV !== "production"));
  if (!form) return undefined;
  return { form, id: m[2] === "new" ? undefined : decodeURIComponent(m[2]) };
}
