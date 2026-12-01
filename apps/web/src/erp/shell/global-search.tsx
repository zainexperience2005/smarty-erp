"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChartColumn, Contact, FileText, Landmark, LayoutGrid, Plus } from "lucide-react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import { Command } from "@/components/ui/command";
import { erpQuery, useErp } from "../lib/api";
import { fmt, labelType, partyName } from "../lib/format";
import { useErpActions } from "../actions";
import { CREATE_COLUMNS } from "./create-menu";
import { SEARCH_PAGES, contactPath, matchesSearch as matches, searchBankTransactions, searchTransactions } from "./search-index";
import { isCreateOff, useVisibility } from "./visibility";

const LIMIT = 6;

/**
 * QBO top-bar search ("Navigate. Find transactions, contacts…"): pages, reports, create actions,
 * transactions, customers / suppliers and accounts. ⌘K / Ctrl+K opens it from anywhere.
 */
export function GlobalSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const { view, create } = useErpActions();
  const [q, setQ] = useState("");
  const { v, off } = useVisibility();
  // Load transactions only once search is used.
  const { S } = useErp();
  const { data: documents, isError: documentsFailed, isPending: documentsPending } = useQuery({
    ...erpQuery("documents"),
    enabled: open,
  });
  const { data: statements, isError: statementsFailed, isPending: statementsPending } = useQuery({
    ...erpQuery("statements"),
    enabled: open,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const results = useMemo(() => {
    const query = q.trim();
    const pages = SEARCH_PAGES.filter((p) => !off(p.href.slice(5))).filter((p) => !query || matches(query, p.label, p.group, p.keywords)).slice(0, query ? LIMIT : 8);
    const actions = query
      ? CREATE_COLUMNS.flatMap((c) => c.items.filter((i) => i.type && !isCreateOff(v, i)).map((i) => ({ label: `Create ${i.label.toLowerCase()}`, type: i.type! }))).filter((a) => matches(query, a.label)).slice(0, 4)
      : [];
    const docs = query && documents ? searchTransactions(query, documents, S?.parties ?? [], 8) : [];
    const bankRows = query && statements ? searchBankTransactions(query, statements, S?.accounts ?? [], LIMIT) : [];
    const parties = query && S ? S.parties.filter((p) => matches(query, p.name, p.email, p.type)).slice(0, LIMIT) : [];
    const accounts = query && S ? S.accounts.filter((a) => matches(query, a.id, a.name, a.type)).slice(0, 4) : [];
    return { pages, actions, docs, bankRows, parties, accounts };
  }, [q, S, documents, statements, off, v]);

  const go = (fn: () => void) => {
    onOpenChange(false);
    setQ("");
    fn();
  };
  const nothing = Object.values(results).every((items) => !items.length);
  const searching = Boolean(q.trim()) && (documentsPending || statementsPending);
  const failed = Boolean(q.trim()) && (documentsFailed || statementsFailed);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Search" description="Find pages, transactions, contacts, accounts and reports" className="sm:max-w-2xl">
      <Command shouldFilter={false}>
        <CommandInput value={q} onValueChange={setQ} placeholder="Navigate. Find transactions, contacts, reports and more." />
        <CommandList className="max-h-[min(460px,60vh)]">
          {q.trim() && documentsFailed && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Transactions could not be loaded.</p>}
          {q.trim() && statementsFailed && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Bank transactions could not be loaded.</p>}
          {nothing && (searching || !failed) && <CommandEmpty>{searching ? "Searching…" : "No results."}</CommandEmpty>}
          {results.bankRows.length > 0 && (
            <CommandGroup heading="Bank transactions">
              {results.bankRows.map((row) => (
                <CommandItem key={row.id} value={`bank:${row.id}`} onSelect={() => go(() => router.push(`/app/banking?statement=${encodeURIComponent(row.id)}`))}>
                  <Landmark aria-hidden />
                  <span className="min-w-0 truncate">{row.description || row.reference}{row.description && row.reference ? ` · ${row.reference}` : ""}</span>
                  <CommandShortcut className="tracking-normal tabular-nums">{fmt(row.amount)}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {results.actions.length > 0 && (
            <CommandGroup heading="Create">
              {results.actions.map((a) => (
                <CommandItem key={a.label} value={`create:${a.label}`} onSelect={() => go(() => create(a.type))}>
                  <Plus aria-hidden /> {a.label}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {results.docs.length > 0 && (
            <CommandGroup heading="Transactions">
              {results.docs.map((d) => (
                <CommandItem key={d.id} value={`doc:${d.id}`} onSelect={() => go(() => view(d.id))}>
                  <FileText aria-hidden />
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{d.number}</span> · {labelType(d.type)}{d.party && S ? ` · ${partyName(S, d.party)}` : ""}
                  </span>
                  <CommandShortcut className="tracking-normal tabular-nums">
                    {d.currency} {fmt(d.amount)}
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {results.parties.length > 0 && (
            <CommandGroup heading="Customers and suppliers">
              {results.parties.map((p) => (
                <CommandItem key={p.id} value={`party:${p.id}`} onSelect={() => go(() => router.push(contactPath(p)))}>
                  <Contact aria-hidden /> {p.name}
                  <CommandShortcut className="tracking-normal">{p.active ? p.type : `${p.type} · inactive`}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {results.accounts.length > 0 && (
            <CommandGroup heading="Accounts">
              {results.accounts.map((a) => (
                <CommandItem key={a.id} value={`account:${a.id}`} onSelect={() => go(() => router.push(`/app/chartofaccounts/${a.id}`))}>
                  <Landmark aria-hidden /> {a.id} · {a.name}
                  <CommandShortcut className="tracking-normal">{a.type}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {results.pages.length > 0 && (
            <CommandGroup heading={q ? "Pages and reports" : "Go to"}>
              {results.pages.map((p) => (
                <CommandItem key={p.href} value={`page:${p.href}`} onSelect={() => go(() => router.push(p.href))}>
                  {p.group === "Reports" ? <ChartColumn aria-hidden /> : <LayoutGrid aria-hidden />} {p.label}
                  <CommandShortcut className="tracking-normal">{p.group}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
