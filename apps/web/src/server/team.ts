import "server-only";
import { getAuth, normalizeEmail } from "./auth";
import { recentSignInAttempts, type SignInAttempt } from "./access-requests";
import { lastLogins, type LoginEvent } from "./activity";
import {
  accessRows,
  companiesFor,
  globalRole,
  globalRoleRows,
  listCompanies,
  ROLE_LABEL,
  setCompanyAccess,
  setGlobalRole,
  type Company,
  type GlobalRole,
} from "./companies";
import { ValidationError } from "./erp/money";
import { mailError, sendAddedEmail } from "./mail";

/**
 * Manage users (Smarty ERP roles):
 *  - CEO: adds anyone, assigns CEO / Chartered Accountant and per-company Admin / Member;
 *  - Chartered Accountant: per-company Admin / Member in every company;
 *  - Admin: Admin / Member in the companies they administer.
 * Only added emails can sign in (see auth.ts).
 */

export type CompanyGrant = { companyId: string; role: "admin" | "member" };
export type TeamUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  createdAt: string;
  globalRole: GlobalRole | null;
  access: CompanyGrant[];
  googleLinked: boolean;
  lastLogin: LoginEvent | null;
  editable: boolean;
};
export type TeamView = {
  me: { id: string; globalRole: GlobalRole | null; manageable: string[] };
  companies: Company[];
  users: TeamUser[];
  attempts: SignInAttempt[];
};

type AuthUser = { id: string; name: string; email: string; image?: string | null; createdAt: Date | string };

const invalid = (message: string, status = 400): never => {
  throw new ValidationError(message, status);
};
const appUrl = () => (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");

/** Company ids where `actor` may grant Admin / Member. */
async function manageable(actor: string): Promise<{ g: GlobalRole | null; ids: Set<string> }> {
  const g = await globalRole(actor);
  const list = await companiesFor(actor);
  const ids = new Set(list.filter((c) => c.role !== "member").map((c) => c.id));
  return { g, ids };
}

export async function teamView(actor: string): Promise<TeamView> {
  const { g, ids } = await manageable(actor);
  if (!g && !ids.size) invalid("Admin access required", 403);
  const ctx = await getAuth().$context;
  const users = (await ctx.internalAdapter.listUsers(1000, 0, { field: "createdAt", direction: "asc" })) as AuthUser[];
  const roles = await globalRoleRows();
  const access = await accessRows();
  const logins = await lastLogins().catch(() => new Map<string, LoginEvent>());
  const companies = (await listCompanies()).filter((c) => g || ids.has(c.id));
  const rows: TeamUser[] = [];
  for (const u of users) {
    const userAccess = access.filter((a) => a.userId === u.id).map((a) => ({ companyId: a.companyId, role: a.role }));
    const ur = roles.get(u.id) ?? null;
    // Admins see the people of their own companies only.
    if (!g && !userAccess.some((a) => ids.has(a.companyId))) continue;
    rows.push({
      id: u.id,
      name: u.name,
      email: u.email,
      image: u.image ?? null,
      createdAt: new Date(u.createdAt).toISOString(),
      globalRole: ur,
      access: g ? userAccess : userAccess.filter((a) => ids.has(a.companyId)),
      googleLinked: (await ctx.internalAdapter.findAccounts(u.id)).some((a) => a.providerId === "google"),
      lastLogin: logins.get(u.id) ?? null,
      editable: u.id !== actor && (g === "ceo" || (!ur && (g === "accountant" || userAccess.every((a) => ids.has(a.companyId))))),
    });
  }
  return { me: { id: actor, globalRole: g, manageable: [...ids] }, companies, users: rows, attempts: g === "ceo" ? await recentSignInAttempts() : [] };
}

function parseGrants(v: unknown): CompanyGrant[] {
  if (!Array.isArray(v)) return [];
  const out = new Map<string, CompanyGrant>();
  for (const x of v as Record<string, unknown>[]) {
    const companyId = String(x?.companyId ?? "");
    const role = x?.role === "admin" ? "admin" : x?.role === "member" ? "member" : null;
    if (companyId && role) out.set(companyId, { companyId, role });
  }
  return [...out.values()];
}
const parseGlobal = (v: unknown): GlobalRole | null => (v === "ceo" || v === "accountant" ? v : null);

/** Applies a user's roles within what `actor` may change. */
async function applyRoles(actor: string, userId: string, globalWanted: GlobalRole | null, grants: CompanyGrant[]) {
  const { g, ids } = await manageable(actor);
  const current = await globalRole(userId);
  if (current && g !== "ceo") invalid("Only the CEO can change a CEO or Chartered Accountant", 403);
  if (globalWanted !== current) {
    if (g !== "ceo") invalid("Only the CEO can assign the CEO or Chartered Accountant role", 403);
    if (userId === actor && globalWanted !== "ceo") invalid("You can't remove your own CEO role");
    await setGlobalRole(userId, globalWanted);
  }
  const all = await listCompanies();
  const allowed = (id: string) => g === "ceo" || g === "accountant" || ids.has(id);
  for (const grant of grants) if (!all.some((c) => c.id === grant.companyId)) invalid("Company not found", 404);
  const existing = (await accessRows()).filter((a) => a.userId === userId);
  for (const c of all) {
    if (!allowed(c.id)) continue;
    const want = grants.find((x) => x.companyId === c.id)?.role ?? null;
    const have = existing.find((x) => x.companyId === c.id)?.role ?? null;
    if (want !== have) await setCompanyAccess(userId, c.id, globalWanted ? null : want);
  }
}

export async function addUser(actor: string, actorName: string, input: Record<string, unknown>) {
  const email = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid("Enter a valid email address");
  const name = String(input.name ?? "").trim() || email.split("@")[0];
  const g = parseGlobal(input.globalRole);
  const grants = parseGrants(input.access);
  if (!g && !grants.length) invalid("Choose at least one company and role");
  const ctx = await getAuth().$context;
  const found = await ctx.internalAdapter.findUserByEmail(email);
  if (found) invalid("This person already has access. Change their roles in the list instead.");
  // Check permissions before creating anything.
  const { g: actorRole, ids } = await manageable(actor);
  if (g && actorRole !== "ceo") invalid("Only the CEO can assign the CEO or Chartered Accountant role", 403);
  if (!actorRole && grants.some((x) => !ids.has(x.companyId))) invalid("You can only add people to companies you administer", 403);
  // No password: Google is attached on their first sign-in (account linking by email).
  const user = await ctx.internalAdapter.createUser({ email, name, emailVerified: true }, { method: "admin" } as never);
  await applyRoles(actor, user.id, g, grants);
  const companies = await listCompanies();
  const label = g ? ROLE_LABEL[g] : grants.map((x) => ROLE_LABEL[x.role]).join(" / ");
  const where = g ? "all companies" : grants.map((x) => companies.find((c) => c.id === x.companyId)?.name ?? "").join(", ");
  let emailSent = true;
  let error: string | undefined;
  try {
    await sendAddedEmail({ to: email, inviter: actorName, role: label, companies: where, link: `${appUrl()}/login` });
  } catch (e) {
    emailSent = false;
    error = mailError(e);
  }
  return { id: user.id, email, emailSent, error };
}

export async function updateUser(actor: string, input: Record<string, unknown>) {
  const id = String(input.id ?? "");
  const ctx = await getAuth().$context;
  if (!(await ctx.internalAdapter.findUserById(id))) invalid("User not found", 404);
  await applyRoles(actor, id, parseGlobal(input.globalRole), parseGrants(input.access));
  return { id };
}

/** CEO: deletes the account. Others: removes the user from the companies they manage. */
export async function removeTeamUser(actor: string, input: Record<string, unknown>) {
  const id = String(input.id ?? "");
  if (id === actor) invalid("You can't remove yourself");
  const ctx = await getAuth().$context;
  const user = (await ctx.internalAdapter.findUserById(id)) as AuthUser | null;
  if (!user) return invalid("User not found", 404);
  const { g, ids } = await manageable(actor);
  if (g === "ceo") {
    await ctx.internalAdapter.deleteUserSessions(id);
    await ctx.internalAdapter.deleteUser(id);
    return { email: user.email, deleted: true };
  }
  if (await globalRole(id)) invalid("Only the CEO can remove a CEO or Chartered Accountant", 403);
  const rows = (await accessRows()).filter((a) => a.userId === id);
  for (const r of rows) if (g === "accountant" || ids.has(r.companyId)) await setCompanyAccess(id, r.companyId, null);
  const left = (await accessRows()).filter((a) => a.userId === id);
  if (!left.length) {
    await ctx.internalAdapter.deleteUserSessions(id);
    await ctx.internalAdapter.deleteUser(id);
    return { email: user.email, deleted: true };
  }
  return { email: user.email, deleted: false };
}
