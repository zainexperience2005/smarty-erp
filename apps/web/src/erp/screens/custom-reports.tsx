"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronDown, FileChartColumn, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { DataTable, FilterBar, PageHeader, StatusBadge, kitColumns, useDataTable, printPage } from "../kit";
import type { CustomReport } from "../lib/custom-reports";
import type { ErpData } from "../lib/types";
import { reportBySlug } from "../reports/reports";
import { ConfirmAction } from "../dialogs/admin";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const REPORTS_CRUMB = { label: "Reports", href: "/app/reports" };

export function CustomReportsScreen() {
  return <WithData resources={["customReports"]}>{(S) => <CustomReports S={S} />}</WithData>;
}

type Row = { r: CustomReport; name: string; base: string; by: string; sharing: string; updated: string };

function CustomReports({ S }: { S: ErpData }) {
  const { dialog } = useUI();
  const mutate = useMutate();
  const [q, setQ] = useState("");

  const rows = useMemo<Row[]>(() => {
    const query = q.trim().toLowerCase();
    return S.customReports
      .map((r) => ({ r, name: r.name, base: reportBySlug(r.base)?.name ?? r.base, by: r.owner === S.currentUser.id ? "You" : "Team member", sharing: r.shared ? "Shared" : "Only me", updated: r.updated.slice(0, 10) }))
      .filter((x) => !query || `${x.name} ${x.base}`.toLowerCase().includes(query));
  }, [S, q]);

  const columns = useMemo(() => {
    const col = kitColumns<Row>();
    return [
      col.accessor("name", {
        header: "Report name",
        meta: { label: "Report name" },
        cell: ({ row, getValue }) => (
          <Link href={`/app/reports/${row.original.r.base}?custom=${row.original.r.id}`} className="font-medium text-brand-dark hover:underline">
            {getValue()}
          </Link>
        ),
      }),
      col.accessor("base", { header: "Based on", meta: { label: "Based on" } }),
      col.accessor("by", { header: "Created by", meta: { label: "Created by" } }),
      col.accessor("sharing", { header: "Sharing", meta: { label: "Sharing" }, cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.accessor("updated", { header: "Last modified", sortFn: "text", meta: { label: "Last modified" } }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const r = row.original.r;
          return (
            <span className="inline-flex items-center gap-0.5">
              <Button variant="ghost" size="sm" className="text-brand-dark" nativeButton={false} render={<Link href={`/app/reports/${r.base}?custom=${r.id}`} />}>
                Run report
              </Button>
              {(r.owner === S.currentUser.id || S.currentUser.isOwner) && (
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${r.name}`} />}>
                    <ChevronDown aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-44">
                    <DropdownMenuItem onClick={() => mutate({ action: "saveCustomReport", id: r.id, name: r.name, base: r.base, settings: r.settings, shared: !r.shared }, { success: r.shared ? "Now only you can see it" : "Shared with everyone in Crossy" })}>
                      {r.shared ? "Stop sharing" : "Share with everyone"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => dialog("Delete custom report", <ConfirmAction destructive text={<p>Delete “{r.name}”? The standard report is not affected.</p>} action={{ action: "deleteCustomReport", id: r.id }} label="Delete" success="Custom report deleted" />, { size: "sm" })}
                    >
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </span>
          );
        },
      }),
    ];
  }, [S, dialog, mutate]);
  const table = useDataTable({ data: rows, columns, getRowId: (x) => x.r.id, pageSize: 50 });

  return (
    <ScreenFrame>
      <PageHeader crumbs={[REPORTS_CRUMB, { label: "Custom reports" }]} title="Custom reports" description="Standard reports saved with your own dates, filters and columns. Shared reports are visible to everyone in Crossy." />
      <FilterBar onPrint={printPage}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search custom reports" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="w-44 pl-8 sm:w-56" />
        </div>
      </FilterBar>
      <DataTable
        table={table}
        empty={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileChartColumn />
              </EmptyMedia>
              <EmptyTitle>No custom reports yet</EmptyTitle>
              <EmptyDescription>Open any standard report, adjust its dates, columns or filter, and choose Save customisation.</EmptyDescription>
            </EmptyHeader>
            <Button nativeButton={false} render={<Link href="/app/reports" />}>
              Go to standard reports
            </Button>
          </Empty>
        }
      />
    </ScreenFrame>
  );
}
