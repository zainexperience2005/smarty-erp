"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Building2, Check, ChevronsUpDown, LayoutGrid, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUI } from "../ui/feedback";

export type CompanyRole = "ceo" | "accountant" | "admin" | "member";
export type CompaniesInfo = { current: string | null; role: CompanyRole | null; globalRole: "ceo" | "accountant" | null; companies: { id: string; name: string; role: CompanyRole }[] };
export const ROLE_NAME: Record<CompanyRole, string> = { ceo: "CEO", accountant: "Chartered Accountant", admin: "Admin", member: "Member" };

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

export const companiesKey = ["companies"] as const;
export function useCompanies() {
  return useQuery({
    queryKey: companiesKey,
    queryFn: async (): Promise<CompaniesInfo> => {
      const res = await fetch("/api/companies", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load companies");
      return res.json();
    },
    staleTime: 60_000,
  });
}

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/companies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? "Request failed");
  return out;
}

/** Opens another company: the whole app reloads so no data from the previous company stays on screen. */
export async function switchCompany(id: string, to = "/app/homepage") {
  await post({ action: "switch", id });
  window.location.assign(to);
}

/** Top-bar company switcher (Smarty ERP is multi-company). */
export function CompanySwitcher({ fallbackName }: { fallbackName?: string }) {
  const { data } = useCompanies();
  const { dialog, toast } = useUI();
  const router = useRouter();
  const current = data?.companies.find((c) => c.id === data.current);
  const name = current?.name ?? fallbackName ?? "Company";
  const multi = (data?.companies.length ?? 0) > 1 || !!data?.globalRole;
  if (!multi)
    return (
      <span className="hidden items-center gap-2.5 sm:flex">
        <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-brand-teal text-[11px] font-bold text-white">{initialsOf(name)}</span>
        <span className="truncate font-semibold">{name}</span>
      </span>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-11 max-w-[52vw] items-center gap-2.5 rounded-xl border bg-card py-1.5 pr-2.5 pl-1.5 text-left shadow-xs outline-none transition-colors hover:border-primary/30 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring sm:max-w-80">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-brand-teal text-[11px] font-bold text-white">{initialsOf(name)}</span>
        <span className="truncate text-sm font-semibold">{name}</span>
        {data?.role && <span className="hidden shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-foreground sm:inline">{ROLE_NAME[data.role]}</span>}
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Companies</DropdownMenuLabel>
          {data?.companies.map((c) => (
            <DropdownMenuItem
              key={c.id}
              onClick={() => {
                if (c.id !== data.current) switchCompany(c.id).catch((e) => toast((e as Error).message, "error"));
              }}
            >
              <Building2 aria-hidden />
              <span className="flex-1 truncate">{c.name}</span>
              {c.id === data.current ? <Check aria-hidden /> : <span className="text-[11px] text-muted-foreground">{ROLE_NAME[c.role]}</span>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {data?.globalRole && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.push("/app/companies")}>
              <LayoutGrid aria-hidden /> All companies dashboard
            </DropdownMenuItem>
            {data.globalRole === "ceo" && (
              <DropdownMenuItem onClick={() => dialog("New company", <NewCompanyForm />, { size: "sm" })}>
                <Plus aria-hidden /> New company
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function NewCompanyForm() {
  const { close, toast } = useUI();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const c = await post({ action: "create", name });
          toast(`${c.name} created`, "success");
          close();
          window.location.assign("/app/homepage");
        } catch (err) {
          toast((err as Error).message, "error");
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="company-name">Company name</Label>
        <Input id="company-name" className="h-9" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} autoFocus />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">The company starts with its own books and the default chart of accounts. You become its owner; add people in Manage users.</p>
      <div className="-mx-5 -mb-5 mt-5 flex justify-end gap-2 rounded-b-xl border-t bg-muted/40 px-5 py-3">
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Creating…" : "Create company"}
        </Button>
      </div>
    </form>
  );
}
