"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, KeyRound, Plug, PlugZap, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { PageHeader } from "../kit";
import { InfoNote } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";
import { useUI } from "../ui/feedback";
import { useCompanies } from "../shell/company-switcher";
import {
  ANY_TARGET,
  CONNECTOR_AREAS,
  CONNECTOR_OPS,
  areaLabel,
  describePerms,
  fullPerms,
  noPerms,
  normalizePerms,
  readOnlyPerms,
  resolveRule,
  type ConnectorPerms,
  type RuleSource,
} from "../lib/connector-areas";
import { ScreenFrame } from "./screen";

type Rule = { userId: string; companyId: string; perms: ConnectorPerms; updatedBy: string | null; updatedAt: string };
type Person = {
  id: string;
  name: string;
  email: string;
  globalRole: "ceo" | "accountant" | null;
  access: { companyId: string; role: "admin" | "member" }[];
  blocked: { by: string | null; at: string } | null;
};
type Connection = { userId: string; clientId: string; clientName: string; since: string; lastIssued: string };
type View = { me: string; companies: { id: string; name: string }[]; users: Person[]; policies: Rule[]; connections: Connection[] };
type LogRow = {
  id: string;
  at: string;
  userId: string | null;
  userEmail: string | null;
  clientName: string | null;
  tool: string;
  action: string | null;
  area: string | null;
  op: string | null;
  companyId: string | null;
  companyName: string | null;
  outcome: "ok" | "error" | "blocked";
  message: string | null;
  durationMs: number | null;
  args: unknown;
};

const ROLE: Record<string, string> = { ceo: "CEO", accountant: "Chartered Accountant", admin: "Admin", member: "Member" };
const OP_LABEL: Record<string, string> = { read: "Read", create: "Create", update: "Update", delete: "Delete" };
const SOURCE_LABEL: Record<RuleSource, string> = {
  "user-company": "this person's rule for this company",
  user: "this person's rule for all companies",
  company: "the rule for everyone in this company",
  default: "the rule for everyone in all companies",
  "built-in": "no rule yet (full access, company roles still apply)",
};
const TOOLS = ["list_companies", "run_report", "search_transactions", "get_transaction", "account_balances", "contacts", "read_records", "create_records", "update_records", "delete_records", "settings"];
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/connector", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? "Request failed");
  return out as Record<string, unknown>;
}

/** /app/settings/connector and /app/settings/connector-log — CEO-only controls for the Claude (MCP) connector. */
export function ConnectorScreen({ tab }: { tab: "access" | "log" }) {
  const info = useCompanies();
  const isCeo = info.data?.globalRole === "ceo";
  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[{ label: "Users", href: "/app/users" }, { label: tab === "log" ? "Connector audit log" : "Connector access" }]}
        title="Connector settings"
        description="Control what each person can do in Smarty ERP through the Claude connector, and see every call it made."
      />
      <nav aria-label="Connector" className="flex gap-1 border-b" data-print="hide">
        {[
          { id: "access", label: "Access", href: "/app/settings/connector" },
          { id: "log", label: "Audit log", href: "/app/settings/connector-log" },
        ].map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", t.id === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {info.isLoading ? (
        <div className="h-64 animate-pulse rounded-xl bg-muted" aria-busy="true" />
      ) : !isCeo ? (
        <InfoNote>Only the CEO can manage the connector.</InfoNote>
      ) : tab === "access" ? (
        <Access />
      ) : (
        <AuditLog />
      )}
    </ScreenFrame>
  );
}

function useView() {
  return useQuery({
    queryKey: ["connector", "settings"],
    queryFn: async (): Promise<View> => {
      const res = await fetch("/api/connector", { cache: "no-store" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? "Could not load connector settings");
      return out;
    },
  });
}

function Access() {
  const q = useView();
  const qc = useQueryClient();
  const { toast } = useUI();
  const [who, setWho] = useState<string>(ANY_TARGET);
  const [company, setCompany] = useState<string>(ANY_TARGET);
  const [draft, setDraft] = useState<ConnectorPerms | null>(null);
  const [busy, setBusy] = useState(false);
  const data = q.data;

  const rules = useMemo(() => (data?.policies ?? []).map((r) => ({ ...r, perms: normalizePerms(r.perms) })), [data]);
  const exact = rules.find((r) => r.userId === who && r.companyId === company) ?? null;
  // What applies to this selection right now (for "All companies" / "Everyone", the closest broader rule).
  const effective = resolveRule(rules, who, company);
  const perms = draft ?? effective.perms;
  const nameOf = (id: string) => (id === ANY_TARGET ? "Everyone" : (data?.users.find((u) => u.id === id)?.name ?? "Removed user"));
  const companyOf = (id: string) => (id === ANY_TARGET ? "All companies" : (data?.companies.find((c) => c.id === id)?.name ?? "Removed company"));

  const select = (u: string, c: string) => {
    setWho(u);
    setCompany(c);
    setDraft(null);
  };
  const run = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      const out = await post(body);
      await qc.invalidateQueries({ queryKey: ["connector"] });
      setDraft(null);
      toast(typeof out.revoked === "number" ? `${done} (${out.revoked} token${out.revoked === 1 ? "" : "s"})` : done, "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Request failed", "error");
    } finally {
      setBusy(false);
    }
  };
  const toggle = (area: keyof ConnectorPerms, op: (typeof CONNECTOR_OPS)[number], on: boolean) => {
    // Writing needs reading: turning a write on also turns read on; turning read off clears the row.
    const have = new Set(perms[area]);
    if (on) {
      have.add(op);
      have.add("read");
    } else if (op === "read") have.clear();
    else have.delete(op);
    setDraft({ ...perms, [area]: CONNECTOR_OPS.filter((o) => have.has(o)) });
  };

  if (q.isLoading) return <div className="h-64 animate-pulse rounded-xl bg-muted" aria-busy="true" />;
  if (q.error || !data) return <InfoNote>{q.error instanceof Error ? q.error.message : "Could not load connector settings"}</InfoNote>;

  const appsOf = (id: string) => data.connections.filter((c) => c.userId === id);
  const roleOf = (u: Person) => (u.globalRole ? ROLE[u.globalRole] : u.access.map((a) => `${ROLE[a.role]} · ${companyOf(a.companyId)}`).join(", ") || "No company");

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Access rules</CardTitle>
          <CardDescription>
            Pick a person and a company, then choose what the connector may do in each area. The most specific rule wins: a person&apos;s rule for one company, then their rule for all companies, then the
            rule for everyone. Company roles and the ERP&apos;s own rules still apply on top.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Person</span>
              <NativeSelect value={who} onChange={(e) => select(e.target.value, company)} className="min-w-56" aria-label="Person">
                <NativeSelectOption value={ANY_TARGET}>Everyone (default)</NativeSelectOption>
                {data.users.map((u) => (
                  <NativeSelectOption key={u.id} value={u.id}>
                    {u.name} · {u.email}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium text-muted-foreground">Company</span>
              <NativeSelect value={company} onChange={(e) => select(who, e.target.value)} className="min-w-52" aria-label="Company">
                <NativeSelectOption value={ANY_TARGET}>All companies</NativeSelectOption>
                {data.companies.map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setDraft(fullPerms())}>
                Full access
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDraft(readOnlyPerms())}>
                Read only
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDraft(noPerms())}>
                No access
              </Button>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            {draft ? "Unsaved changes. " : ""}
            {nameOf(who)} in {companyOf(company)} {exact ? "has its own rule" : <>currently follows {SOURCE_LABEL[effective.source]}</>}.
          </p>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/50 text-xs text-muted-foreground">
                  <th className="px-3 py-2 text-left font-semibold">Area</th>
                  {CONNECTOR_OPS.map((o) => (
                    <th key={o} className="w-24 px-3 py-2 text-center font-semibold">
                      {OP_LABEL[o]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CONNECTOR_AREAS.map((a) => (
                  <tr key={a.id} className="border-t">
                    <td className="px-3 py-2">
                      <div className="font-medium">{a.label}</div>
                      <div className="text-xs text-muted-foreground">{a.hint}</div>
                    </td>
                    {CONNECTOR_OPS.map((o) => (
                      <td key={o} className="px-3 py-2 text-center">
                        <Checkbox
                          aria-label={`${OP_LABEL[o]} ${a.label}`}
                          checked={perms[a.id].includes(o)}
                          onCheckedChange={(v) => toggle(a.id, o, !!v)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || (!draft && !!exact)} onClick={() => run({ action: "savePolicy", user: who, company, perms }, "Access rule saved")}>
              Save rule
            </Button>
            {draft && (
              <Button variant="outline" disabled={busy} onClick={() => setDraft(null)}>
                Discard changes
              </Button>
            )}
            {exact && (
              <Button variant="outline" disabled={busy} onClick={() => run({ action: "clearPolicy", user: who, company }, "Rule removed")}>
                Remove this rule
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">People</h2>
        <SimpleTable
          cols={["Name", "Role", "Connector", "Connected apps", "Access (all companies)", ""]}
          rows={data.users.map((u) => {
            const apps = appsOf(u.id);
            return [
              <div key="n">
                <div className="font-medium">{u.name}</div>
                <div className="text-xs text-muted-foreground">{u.email}</div>
              </div>,
              <span key="r" className="text-sm">
                {roleOf(u)}
              </span>,
              u.blocked ? (
                <Badge key="s" variant="destructive">
                  Off
                </Badge>
              ) : (
                <Badge key="s" variant="secondary">
                  On
                </Badge>
              ),
              apps.length ? (
                <span key="a" className="text-sm" title={apps.map((a) => `${a.clientName}: since ${when(a.since)}`).join("\n")}>
                  {Object.entries(apps.reduce<Record<string, number>>((m, a) => ((m[a.clientName] = (m[a.clientName] ?? 0) + 1), m), {}))
                    .map(([name, n]) => (n > 1 ? `${name} (${n} sign-ins)` : name))
                    .join(", ")}
                </span>
              ) : (
                <span key="a" className="text-sm text-muted-foreground">
                  None
                </span>
              ),
              <span key="p" className="text-xs text-muted-foreground">
                {describePerms(resolveRule(rules, u.id, ANY_TARGET).perms)}
              </span>,
              <div key="x" className="flex flex-wrap justify-end gap-1">
                <Button size="sm" variant="ghost" onClick={() => select(u.id, ANY_TARGET)}>
                  Edit access
                </Button>
                {u.id !== data.me &&
                  (u.blocked ? (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ action: "unblock", user: u.id }, `Connector turned on for ${u.name}`)}>
                      <PlugZap aria-hidden /> Turn on
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ action: "block", user: u.id }, `Connector turned off for ${u.name}`)}>
                      <Plug aria-hidden /> Turn off
                    </Button>
                  ))}
                <Button size="sm" variant="ghost" disabled={busy || !apps.length} onClick={() => run({ action: "revoke", user: u.id }, `Signed ${u.name} out of the connector`)}>
                  <KeyRound aria-hidden /> Revoke tokens
                </Button>
              </div>,
            ];
          })}
        />
        <p className="text-xs text-muted-foreground">
          Turn off stops every tool call and new sign-ins for that person and revokes their tokens. Revoke tokens signs their connected apps out; they can connect again.
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Saved rules</h2>
        <SimpleTable
          cols={["Person", "Company", "Allowed", "Updated", ""]}
          empty="No rules yet: the connector can do everything a person's company role allows."
          rows={rules.map((r) => [
            nameOf(r.userId),
            companyOf(r.companyId),
            <span key="p" className="text-xs">
              {describePerms(r.perms)}
            </span>,
            <span key="u" className="text-xs text-muted-foreground">
              {when(r.updatedAt)}
              {r.updatedBy ? ` · ${nameOf(r.updatedBy)}` : ""}
            </span>,
            <div key="x" className="flex justify-end gap-1">
              <Button size="sm" variant="ghost" onClick={() => select(r.userId, r.companyId)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ action: "clearPolicy", user: r.userId, company: r.companyId }, "Rule removed")}>
                Remove
              </Button>
            </div>,
          ])}
        />
      </section>
    </div>
  );
}

const PAGE = 100;

function AuditLog() {
  const view = useView();
  const [f, setF] = useState({ user: "", company: "", tool: "", op: "", outcome: "", from: "", to: "", text: "" });
  const [offset, setOffset] = useState(0);
  const set = (k: keyof typeof f, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setOffset(0);
  };
  const params = new URLSearchParams({ view: "log", limit: String(PAGE), offset: String(offset), ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
  const q = useQuery({
    queryKey: ["connector", "log", params.toString()],
    queryFn: async (): Promise<{ total: number; rows: LogRow[] }> => {
      const res = await fetch(`/api/connector?${params}`, { cache: "no-store" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? "Could not load the connector log");
      return out;
    },
  });
  const rows = q.data?.rows ?? [];
  const total = q.data?.total ?? 0;
  const exportCsv = () => {
    const head = ["When", "User", "App", "Tool", "Action", "Area", "Operation", "Company", "Result", "Message", "Duration ms"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [head, ...rows.map((r) => [when(r.at), r.userEmail, r.clientName, r.tool, r.action, r.area ? areaLabel(r.area) : "", r.op, r.companyName, r.outcome, r.message, r.durationMs])].map((l) => l.map(esc).join(","));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "connector-log.csv" });
    a.click();
    URL.revokeObjectURL(url);
  };
  const sel = (k: keyof typeof f, label: string, options: { value: string; label: string }[]) => (
    <NativeSelect value={f[k]} onChange={(e) => set(k, e.target.value)} aria-label={label} size="sm">
      <NativeSelectOption value="">{label}: all</NativeSelectOption>
      {options.map((o) => (
        <NativeSelectOption key={o.value} value={o.value}>
          {o.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2" data-print-filters>
        {sel("user", "User", (view.data?.users ?? []).map((u) => ({ value: u.id, label: u.name })))}
        {sel("company", "Company", (view.data?.companies ?? []).map((c) => ({ value: c.id, label: c.name })))}
        {sel("tool", "Tool", TOOLS.map((t) => ({ value: t, label: t })))}
        {sel("op", "Operation", CONNECTOR_OPS.map((o) => ({ value: o, label: OP_LABEL[o] })))}
        {sel("outcome", "Result", [
          { value: "ok", label: "Succeeded" },
          { value: "blocked", label: "Blocked" },
          { value: "error", label: "Failed" },
        ])}
        <Input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} aria-label="From" className="h-7 w-36" />
        <Input type="date" value={f.to} onChange={(e) => set("to", e.target.value)} aria-label="To" className="h-7 w-36" />
        <Input value={f.text} onChange={(e) => set("text", e.target.value)} placeholder="Search action, message or details" aria-label="Search" className="h-7 w-60" />
        <div className="ml-auto flex gap-1" data-print="hide">
          <Button size="icon-sm" variant="ghost" onClick={() => q.refetch()} aria-label="Refresh">
            <RefreshCw aria-hidden />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={exportCsv} disabled={!rows.length} aria-label="Export CSV">
            <Download aria-hidden />
          </Button>
        </div>
      </div>
      {q.error ? (
        <InfoNote>{q.error instanceof Error ? q.error.message : "Could not load the connector log"}</InfoNote>
      ) : (
        <SimpleTable
          dense
          loading={q.isLoading}
          empty="No connector calls match these filters."
          cols={["When", "User", "Tool", "Action", "Company", "Result", "Details"]}
          rows={rows.map((r) => [
            <span key="w" className="whitespace-nowrap text-xs">
              {when(r.at)}
            </span>,
            <div key="u">
              <div className="text-sm">{r.userEmail ?? "Unknown"}</div>
              {r.clientName && <div className="text-xs text-muted-foreground">{r.clientName}</div>}
            </div>,
            <code key="t" className="text-xs">
              {r.tool}
            </code>,
            <div key="a" className="text-xs">
              <div>{r.action ?? "—"}</div>
              {(r.area || r.op) && (
                <div className="text-muted-foreground">
                  {r.op ? OP_LABEL[r.op] ?? r.op : ""}
                  {r.area ? ` · ${areaLabel(r.area)}` : ""}
                </div>
              )}
            </div>,
            <span key="c" className="text-sm">
              {r.companyName ?? "—"}
            </span>,
            <Badge key="o" variant={r.outcome === "ok" ? "secondary" : r.outcome === "blocked" ? "destructive" : "outline"}>
              {r.outcome === "ok" ? "Succeeded" : r.outcome === "blocked" ? "Blocked" : "Failed"}
            </Badge>,
            <details key="d" className="max-w-md text-xs">
              <summary className="cursor-pointer text-muted-foreground">{r.message ? r.message.slice(0, 90) + (r.message.length > 90 ? "…" : "") : `${r.durationMs ?? 0} ms`}</summary>
              {r.message && <p className="mt-1 whitespace-pre-wrap">{r.message}</p>}
              <pre className="mt-1 max-h-48 overflow-auto rounded bg-muted p-2 whitespace-pre-wrap">{JSON.stringify(r.args, null, 2)}</pre>
            </details>,
          ])}
        />
      )}
      <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground" data-print="hide">
        <span>{total ? `${offset + 1}–${Math.min(offset + PAGE, total)} of ${total}` : "0 calls"}</span>
        <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
          Previous
        </Button>
        <Button size="sm" variant="outline" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
          Next
        </Button>
      </div>
    </div>
  );
}
