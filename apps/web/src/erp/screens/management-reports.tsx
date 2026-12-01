"use client";

import { useMemo, useState } from "react";
import { Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { PdfPreview } from "../kit/pdf-preview";
import { DateRangeChip, PageHeader, resolveRange, type DateRange } from "../kit";
import { InfoNote, TextInput } from "../kit/fields";
import { DEFAULT_PACK, MAX_PACK_REPORTS, PACK_REPORTS, packUrl, type PackRequest } from "../lib/management-pack";
import { today } from "../lib/format";
import type { ErpData } from "../lib/types";
import { SECTIONS } from "../reports/reports";
import { ScreenFrame, WithData } from "./screen";

const REPORTS_CRUMB = { label: "Reports", href: "/app/reports" };

export function ManagementReportsScreen() {
  return <WithData resources={[]}>{(S) => <ManagementReports S={S} />}</WithData>;
}

function ManagementReports({ S }: { S: ErpData }) {
  const [range, setRange] = useState<DateRange>({ preset: "lastMonth" });
  const [chosen, setChosen] = useState<string[]>(DEFAULT_PACK);
  const [title, setTitle] = useState("Management report");
  const [subtitle, setSubtitle] = useState("");
  const [preparedBy, setPreparedBy] = useState(S.currentUser.name);
  const [preview, setPreview] = useState<string>("");

  const resolved = resolveRange(range);
  const request = useMemo<PackRequest>(
    () => ({ from: resolved.from ?? "2000-01-01", to: resolved.to ?? today(), reports: PACK_REPORTS.filter((r) => chosen.includes(r.slug)).map((r) => r.slug), title: title.trim() || "Management report", subtitle: subtitle.trim(), preparedBy: preparedBy.trim() || S.currentUser.name }),
    [resolved.from, resolved.to, chosen, title, subtitle, preparedBy, S.currentUser.name],
  );
  const ready = request.reports.length > 0 && request.reports.length <= MAX_PACK_REPORTS;
  const toggle = (slug: string, on: boolean) => setChosen((c) => (on ? [...c, slug] : c.filter((s) => s !== slug)));

  return (
    <ScreenFrame wide>
      <PageHeader
        crumbs={[REPORTS_CRUMB, { label: "Management reports" }]}
        title="Management reports"
        description="A PDF pack for the period: cover page, contents and the reports you choose, ready to share with the CEO or your accountant."
        actions={
          <Button variant="outline" size="lg" disabled={!ready} onClick={() => setPreview(packUrl(request))}>
            <FileText aria-hidden /> Preview
          </Button>
        }
        primary={
          <Button size="lg" disabled={!ready} nativeButton={false} render={<a href={ready ? packUrl(request, true) : undefined} />}>
            <Download aria-hidden /> Download PDF
          </Button>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-4" aria-label="Pack settings">
          <div>
            <p className="mb-1.5 text-sm font-medium">Period</p>
            <DateRangeChip value={range} onChange={setRange} />
            <p className="mt-1 text-xs text-muted-foreground">Balance sheet and ageing reports are as of the last day.</p>
          </div>
          <TextInput label="Title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          <TextInput label="Subtitle (optional)" value={subtitle} maxLength={120} placeholder="e.g. October 2026 board pack" onChange={(e) => setSubtitle(e.target.value)} />
          <TextInput label="Prepared by" value={preparedBy} maxLength={80} onChange={(e) => setPreparedBy(e.target.value)} />
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium">
              Reports ({request.reports.length}/{MAX_PACK_REPORTS})
            </legend>
            {SECTIONS.map((section) => {
              const items = PACK_REPORTS.filter((r) => r.section === section);
              if (!items.length) return null;
              return (
                <div key={section} className="flex flex-col gap-1.5">
                  <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{section}</p>
                  {items.map((r) => (
                    <label key={r.slug} className="flex items-center gap-2 text-sm">
                      <Checkbox checked={chosen.includes(r.slug)} disabled={!chosen.includes(r.slug) && chosen.length >= MAX_PACK_REPORTS} onCheckedChange={(on) => toggle(r.slug, !!on)} />
                      {r.name}
                    </label>
                  ))}
                </div>
              );
            })}
          </fieldset>
          {!ready && <InfoNote tone="warn">Choose between 1 and {MAX_PACK_REPORTS} reports.</InfoNote>}
        </section>
        <section className="min-h-[60vh] overflow-hidden rounded-xl border bg-muted/40" aria-label="Preview">
          {preview ? (
            <PdfPreview url={preview} title="Management report preview" className="h-[75vh] rounded-none border-0" />
          ) : (
            <div className="flex h-full min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
              <FileText className="size-8" aria-hidden />
              <p>Choose the period and reports, then press Preview. Reports appear in the order of the standard reports catalog.</p>
            </div>
          )}
        </section>
      </div>
    </ScreenFrame>
  );
}
