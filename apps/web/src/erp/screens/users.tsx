"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pencil, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { initials } from "../lib/format";
import type { ErpData } from "../lib/types";
import { useUI } from "../ui/feedback";
import { InfoNote } from "../kit/fields";
import { SectionTitle, SimpleTable } from "../kit/simple-table";
import { PageHeader } from "../kit";
import { ScreenFrame, WithData } from "./screen";
import { useRouter } from "next/navigation";

/**
 * The Users app (Smarty ERP). Only people added here can sign in.
 * CEO: everyone and every role. Chartered Accountant: Admin / Member in any company.
 * Admin: Admin / Member in the companies they administer.
 */

type GlobalRole = "ceo" | "accountant";
type CompanyRole = "admin" | "member";
type Grant = { companyId: string; role: CompanyRole };
export type LoginEvent = { id: string; method: string; methodLabel: string; device: string; ip: string | null; place: string; created: string };
type TeamUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  createdAt: string;
  globalRole: GlobalRole | null;
  access: Grant[];
  googleLinked: boolean;
  lastLogin: LoginEvent | null;
  editable: boolean;
};
type Company = { id: string; name: string };
type TeamView = { me: { id: string; globalRole: GlobalRole | null; manageable: string[] }; companies: Company[]; users: TeamUser[]; attempts: { email: string; at: string; count: number }[] };
type AddResult = { email: string; emailSent: boolean; error?: string };

export const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

async function api<T>(body?: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/users", {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await res.json().catch(() => ({ error: "Unexpected server response" }));
  if (!res.ok) throw new Error(result.error ?? "Request failed");
  return result as T;
}

export const usersKey = ["users"] as const;
export const useUsers = (enabled: boolean) => useQuery({ queryKey: usersKey, queryFn: () => api<TeamView>(), enabled });

const GLOBAL_LABEL: Record<GlobalRole, string> = { ceo: "CEO", accountant: "Chartered Accountant" };
const COMPANY_LABEL: Record<CompanyRole, string> = { admin: "Admin", member: "Member" };

function roleSummary(u: TeamUser, companies: Company[]) {
  if (u.globalRole) return `${GLOBAL_LABEL[u.globalRole]} · all companies`;
  if (!u.access.length) return "No company";
  return u.access.map((a) => `${COMPANY_LABEL[a.role]} · ${companies.find((c) => c.id === a.companyId)?.name ?? "—"}`).join("\n");
}

export type UsersSection = "people" | "add" | "roles" | "requests" | "activity";
const SECTION_META: Record<UsersSection, { title: string; description: string }> = {
  people: { title: "People", description: "Everyone who can sign in to Smarty ERP, with their role in each company." },
  add: { title: "Add a person", description: "Only people added here can sign in. They sign in with the Google account of this email." },
  roles: { title: "Roles & access", description: "Who can open which company, at a glance. CEO and Chartered Accountant cover every company." },
  requests: { title: "Sign-in requests", description: "Google accounts that tried to sign in without being added. The CEO is emailed about each one." },
  activity: { title: "Sign-in activity", description: "When each person last signed in, from which device and place." },
};

/** /app/users… — the Users app (separate from Settings): people, add, roles matrix, refused sign-ins, activity. */
export function UsersScreen({ section }: { section: UsersSection }) {
  return <WithData resources={[]}>{(S) => <UsersApp S={S} section={section} />}</WithData>;
}

function UsersApp({ S, section }: { S: ErpData; section: UsersSection }) {
  const data = useUsers(S.currentUser.isOwner);
  const router = useRouter();
  const meta = SECTION_META[section];
  const header = (
    <PageHeader
      crumbs={[{ label: "Users", href: "/app/users" }, { label: meta.title }]}
      title={meta.title}
      description={meta.description}
      primary={
        section !== "add" && S.currentUser.isOwner ? (
          <Button size="lg" onClick={() => router.push("/app/users/add")}>
            <UserPlus aria-hidden /> Add person
          </Button>
        ) : undefined
      }
    />
  );
  if (!S.currentUser.isOwner)
    return (
      <ScreenFrame>
        {header}
        <InfoNote>Only the CEO, Chartered Accountants and company Admins can manage users. Ask one of them to change your access.</InfoNote>
      </ScreenFrame>
    );
  const view = data.data;
  const users = view?.users ?? [];
  return (
    <ScreenFrame>
      {header}
      {data.error && <InfoNote tone="warn">{(data.error as Error).message}</InfoNote>}
      {section === "people" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {(
              [
                ["People", users.length, "bg-accent text-primary"],
                ["CEO & Chartered Accountants", users.filter((u) => u.globalRole).length, "bg-accent text-primary"],
                ["Admins", users.filter((u) => u.access.some((a) => a.role === "admin")).length, "bg-success-soft text-success"],
                ["Not signed in yet", users.filter((u) => !u.lastLogin && !u.googleLinked).length, "bg-warning-soft text-warning"],
              ] as const
            ).map(([label, n, tone]) => (
              <div key={label} className="flex items-center justify-between rounded-xl border bg-card p-4 shadow-card">
                <span className="flex flex-col gap-1">
                  <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
                  <span className="text-2xl font-bold tabular-nums">{data.isPending ? "…" : n}</span>
                </span>
                <span className={"flex size-10 items-center justify-center rounded-full " + tone} aria-hidden>
                  <UserPlus className="size-5" />
                </span>
              </div>
            ))}
          </div>
          <SimpleTable
            loading={data.isPending}
            cols={["User", "Role", "Last sign-in", "Added", ""]}
            rows={users.map((u) => [
              <UserCell key="u" u={u} me={view!.me.id} />,
              <span key="r" className="whitespace-pre-line text-sm">
                {roleSummary(u, view!.companies)}
              </span>,
              <LastSignIn key="g" u={u} />,
              new Date(u.createdAt).toLocaleDateString("en-GB"),
              u.editable ? <RowActions key="a" u={u} view={view!} /> : "",
            ])}
            empty="Nobody has been added yet."
          />
          <p className="text-xs text-muted-foreground">
            CEO: every company, creates companies and assigns roles. Chartered Accountant: every company, all operations. Admin: full access to their own company. Member: creates and
            posts transactions in their company.
          </p>
        </>
      )}
      {section === "add" && view && <AddCard view={view} initialEmail={new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).get("email") ?? ""} />}
      {section === "roles" && view && (
        <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-[13px] text-muted-foreground">
              <tr>
                <th className="h-11 px-4 text-left font-medium">Person</th>
                {view.companies.map((c) => (
                  <th key={c.id} className="h-11 px-4 text-left font-medium whitespace-nowrap">
                    {c.name}
                  </th>
                ))}
                <th className="h-11 px-4" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t">
                  <td className="px-4 py-3">
                    <UserCell u={u} me={view.me.id} />
                  </td>
                  {view.companies.map((c) => {
                    const role = u.globalRole ?? u.access.find((a) => a.companyId === c.id)?.role;
                    return (
                      <td key={c.id} className="px-4 py-3">
                        {role ? (
                          <span className={"rounded-full px-2.5 py-0.5 text-xs font-semibold " + (role === "ceo" || role === "accountant" ? "bg-accent text-accent-foreground" : role === "admin" ? "bg-success-soft text-success" : "bg-secondary text-foreground")}>
                            {role === "ceo" ? "CEO" : role === "accountant" ? "Chartered Accountant" : COMPANY_LABEL[role]}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-4 py-3 text-right">{u.editable ? <RowActions u={u} view={view} /> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {section === "requests" && view && (
        <SimpleTable
          cols={["Email", "Last attempt", "Attempts", ""]}
          rows={view.attempts.map((a) => [
            a.email,
            when(a.at),
            String(a.count),
            <Button key="b" size="sm" variant="outline" onClick={() => router.push(`/app/users/add?email=${encodeURIComponent(a.email)}`)}>
              <UserPlus aria-hidden /> Add
            </Button>,
          ])}
          empty={view.me.globalRole === "ceo" ? "No refused sign-ins in the last 30 days." : "Only the CEO sees refused sign-ins."}
        />
      )}
      {section === "activity" && (
        <SimpleTable
          loading={data.isPending}
          cols={["User", "Last sign-in", "Device", "Place"]}
          rows={[...users]
            .sort((a, b) => (b.lastLogin?.created ?? "").localeCompare(a.lastLogin?.created ?? ""))
            .map((u) => [
              <UserCell key="u" u={u} me={view!.me.id} />,
              u.lastLogin ? when(u.lastLogin.created) : u.googleLinked ? "Signed in" : "Not signed in yet",
              u.lastLogin ? `${u.lastLogin.methodLabel} · ${u.lastLogin.device}` : "—",
              u.lastLogin?.place ?? "—",
            ])}
        />
      )}
    </ScreenFrame>
  );
}

function LastSignIn({ u }: { u: TeamUser }) {
  return u.lastLogin ? (
    <span className="flex flex-col">
      <span>{when(u.lastLogin.created)}</span>
      <span className="text-xs text-muted-foreground">
        {u.lastLogin.device} · {u.lastLogin.place}
      </span>
    </span>
  ) : u.googleLinked ? (
    <span>Signed in</span>
  ) : (
    <span className="text-muted-foreground">Not signed in yet</span>
  );
}

function UserCell({ u, me }: { u: TeamUser; me: string }) {
  return (
    <div className="flex items-center gap-2.5">
      {u.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={u.image} alt="" referrerPolicy="no-referrer" className="size-8 rounded-full" />
      ) : (
        <span className="flex size-8 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">{initials(u.name || u.email)}</span>
      )}
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">
          {u.name}
          {u.id === me ? " (you)" : ""}
        </span>
        <span className="truncate text-xs text-muted-foreground">{u.email}</span>
      </span>
    </div>
  );
}

function useTeamMutation<T>(fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  const { toast } = useUI();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: usersKey }),
    onError: (e) => toast((e as Error).message, "error"),
  });
}

type RolesValue = { globalRole: GlobalRole | ""; access: Record<string, CompanyRole | "">; single: CompanyRole };

/** Role picker: CEO / Chartered Accountant (CEO only), or Admin / Member per company. */
function RolesEditor({ view, value, onChange }: { view: TeamView; value: RolesValue; onChange: (v: RolesValue) => void }) {
  const isCeo = view.me.globalRole === "ceo";
  const mode = value.globalRole || "company";
  return (
    <div className="flex flex-col gap-3">
      {isCeo && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="role-kind">Role</Label>
          <NativeSelect id="role-kind" value={mode} onChange={(e) => onChange({ ...value, globalRole: e.target.value === "company" ? "" : (e.target.value as GlobalRole) })} className="[&_select]:h-9">
            <NativeSelectOption value="company">Admin or Member of chosen companies</NativeSelectOption>
            <NativeSelectOption value="accountant">Chartered Accountant (all companies)</NativeSelectOption>
            <NativeSelectOption value="ceo">CEO (all companies)</NativeSelectOption>
          </NativeSelect>
        </div>
      )}
      {mode === "company" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Companies</legend>
          {view.companies.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <span className="text-sm">{c.name}</span>
              <NativeSelect
                aria-label={`Role in ${c.name}`}
                value={value.access[c.id] ?? ""}
                onChange={(e) => onChange({ ...value, access: { ...value.access, [c.id]: e.target.value as CompanyRole | "" } })}
                className="[&_select]:h-8"
              >
                <NativeSelectOption value="">No access</NativeSelectOption>
                <NativeSelectOption value="member">Member</NativeSelectOption>
                <NativeSelectOption value="admin">Admin</NativeSelectOption>
              </NativeSelect>
            </div>
          ))}
        </fieldset>
      )}
    </div>
  );
}

const toPayload = (v: RolesValue) => ({
  globalRole: v.globalRole || null,
  access: v.globalRole
    ? []
    : Object.entries(v.access)
        .filter(([, r]) => r)
        .map(([companyId, role]) => ({ companyId, role })),
});

function AddCard({ view, initialEmail }: { view: TeamView; initialEmail: string }) {
  const { toast } = useUI();
  const [email, setEmail] = useState(initialEmail);
  const [name, setName] = useState("");
  const [roles, setRoles] = useState<RolesValue>({ globalRole: "", access: {}, single: "member" });
  const add = useTeamMutation((v: Record<string, unknown>) => api<AddResult>({ action: "add", ...v }));
  return (
    <section className="rounded-xl border bg-card p-4 md:p-5">
      <SectionTitle>Add a person</SectionTitle>
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(
            { email, name, ...toPayload(roles) },
            {
              onSuccess: (r) => {
                const res = r as AddResult;
                setEmail("");
                setName("");
                setRoles({ globalRole: "", access: {}, single: "member" });
                toast(res.emailSent ? `${res.email} added and emailed` : `${res.email} added. Email not sent (${res.error}); tell them to sign in with Google.`, res.emailSent ? "success" : "info");
              },
            },
          );
        }}
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="add-email">Google account email</Label>
            <Input id="add-email" type="email" className="h-9" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="add-name">Name (optional)</Label>
            <Input id="add-name" className="h-9" value={name} onChange={(e) => setName(e.target.value)} placeholder="Taken from Google when they sign in" />
          </div>
          <Button type="submit" size="lg" className="self-start" disabled={add.isPending}>
            <UserPlus aria-hidden /> {add.isPending ? "Adding…" : "Add person"}
          </Button>
          <p className="text-xs text-muted-foreground">They can sign in with Google straight away. Anyone not added sees “contact your admin” and the CEO is emailed.</p>
        </div>
        <RolesEditor view={view} value={roles} onChange={setRoles} />
      </form>
    </section>
  );
}

function RowActions({ u, view }: { u: TeamUser; view: TeamView }) {
  const { dialog } = useUI();
  const remove = useTeamMutation((id: string) => api({ action: "remove", id }));
  return (
    <div className="flex justify-end gap-1">
      <Button size="icon-sm" variant="ghost" aria-label={`Edit roles of ${u.email}`} onClick={() => dialog(`Roles · ${u.name || u.email}`, <EditRoles u={u} view={view} />, { size: "sm" })}>
        <Pencil aria-hidden />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={`Remove ${u.email}`}
        disabled={remove.isPending}
        onClick={() => {
          if (window.confirm(`Remove ${u.email}? They are signed out and lose access to the companies you manage. Their records stay.`)) remove.mutate(u.id);
        }}
      >
        <Trash2 aria-hidden />
      </Button>
    </div>
  );
}

function EditRoles({ u, view }: { u: TeamUser; view: TeamView }) {
  const { close, toast } = useUI();
  const [roles, setRoles] = useState<RolesValue>({
    globalRole: u.globalRole ?? "",
    access: Object.fromEntries(u.access.map((a) => [a.companyId, a.role])),
    single: "member",
  });
  const save = useTeamMutation((v: Record<string, unknown>) => api({ action: "update", id: u.id, ...v }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(toPayload(roles), {
          onSuccess: () => {
            toast("Roles saved", "success");
            close();
          },
        });
      }}
    >
      <RolesEditor view={view} value={roles} onChange={setRoles} />
      <div className="-mx-5 -mb-5 mt-5 flex justify-end gap-2 rounded-b-xl border-t bg-muted/40 px-5 py-3">
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
      </div>
    </form>
  );
}
