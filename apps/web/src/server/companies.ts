import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { initCompany } from "./erp/engine";
import { ValidationError } from "./erp/money";
import { getPool, isSchemaName, runInCompany, tenantStore, transaction, type CompanyRole, type TenantStore } from "./db";

/**
 * Smarty ERP is multi-company. Each company's books live in their own Postgres schema
 * (`co_<id>`), created from the same migrations. Who can open which company is kept in `public`:
 *  - smarty_roles: company-wide roles — CEO (everything, creates companies, assigns roles) and
 *    Chartered Accountant (all companies, all operations);
 *  - smarty_access: per-company roles — Admin (owner rights in that company) and Member.
 */

export type Company = { id: string; name: string; schema: string; createdAt: string };
export type CompanyAccess = Company & { role: CompanyRole };
export type GlobalRole = "ceo" | "accountant";

export const ROLE_LABEL: Record<CompanyRole, string> = { ceo: "CEO", accountant: "Chartered Accountant", admin: "Admin", member: "Member" };
export const COMPANY_COOKIE = "smarty-company";

const fail = (message: string, status = 400): never => {
  throw new ValidationError(message, status);
};

/** Shared tables in `public`. Safe to run repeatedly. */
export async function ensurePlatformTables() {
  const pool = getPool();
  await runInCompany({}, async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_companies (
      id text PRIMARY KEY, name text NOT NULL, schema_name text NOT NULL UNIQUE,
      created_by text, created_at timestamptz NOT NULL DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_roles (
      user_id text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
      role text NOT NULL CHECK (role IN ('ceo','accountant')))`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_access (
      user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
      company_id text NOT NULL REFERENCES public.smarty_companies(id) ON DELETE CASCADE,
      role text NOT NULL CHECK (role IN ('admin','member')),
      PRIMARY KEY (user_id, company_id))`);
    await pool.query(`CREATE TABLE IF NOT EXISTS public.smarty_signin_attempts (
      id bigserial PRIMARY KEY, email text NOT NULL, at timestamptz NOT NULL DEFAULT now())`);
  });
}

const rowToCompany = (r: { id: string; name: string; schema_name: string; created_at: string }): Company => ({
  id: r.id,
  name: r.name,
  schema: r.schema_name,
  createdAt: r.created_at,
});

export async function listCompanies(): Promise<Company[]> {
  const { rows } = await getPool().query<{ id: string; name: string; schema_name: string; created_at: string }>(
    "SELECT id,name,schema_name,created_at FROM public.smarty_companies ORDER BY created_at, name",
  );
  return rows.map(rowToCompany);
}

export async function globalRole(userId: string): Promise<GlobalRole | null> {
  const { rows } = await getPool().query<{ role: GlobalRole }>("SELECT role FROM public.smarty_roles WHERE user_id=$1", [userId]);
  return rows[0]?.role ?? null;
}

/** Companies this user can open, with their role in each. */
export async function companiesFor(userId: string): Promise<CompanyAccess[]> {
  const g = await globalRole(userId);
  const all = await listCompanies();
  if (g) return all.map((c) => ({ ...c, role: g }));
  const { rows } = await getPool().query<{ company_id: string; role: "admin" | "member" }>(
    "SELECT company_id, role FROM public.smarty_access WHERE user_id=$1",
    [userId],
  );
  const byId = new Map(rows.map((r) => [r.company_id, r.role]));
  return all.filter((c) => byId.has(c.id)).map((c) => ({ ...c, role: byId.get(c.id)! }));
}

/** Reads the chosen company from the request's cookie (or `x-company` header). */
export function requestedCompany(headers: Headers): string | null {
  const h = headers.get("x-company");
  if (h) return h;
  const cookie = headers.get("cookie") ?? "";
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${COMPANY_COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/**
 * Puts the request into the user's chosen company (or their first one). Fills the mutable store
 * that `enterTenant()` created, so every later query of this request uses that company's schema.
 */
export async function selectCompany(store: TenantStore, userId: string, headers: Headers): Promise<CompanyAccess | null> {
  const list = await companiesFor(userId);
  const wanted = requestedCompany(headers);
  const chosen = list.find((c) => c.id === wanted) ?? list[0] ?? null;
  store.userId = userId;
  if (!chosen) return null;
  store.schema = chosen.schema;
  store.companyId = chosen.id;
  store.companyName = chosen.name;
  store.role = chosen.role;
  return chosen;
}

/** Owner rights in the current company: CEO, Chartered Accountant and Admin. */
export const hasOwnerRights = (role: CompanyRole | undefined) => role === "ceo" || role === "accountant" || role === "admin";

/** Role of `userId` in the current company context, when the context belongs to that user. */
export function contextRole(userId: string): CompanyRole | undefined {
  const s = tenantStore();
  return s?.userId === userId ? s.role : undefined;
}

// ── Company creation ─────────────────────────────────────────────────────────────────

function migrationFolders() {
  const dir = path.resolve(process.cwd(), "drizzle");
  return fs
    .readdirSync(dir)
    .filter((f) => fs.statSync(path.join(dir, f)).isDirectory())
    .sort()
    .map((name) => ({ name, sql: fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8") }));
}

/** Applies the ERP migrations to one company schema (tracked per schema). */
export async function migrateCompanySchema(schema: string) {
  if (!isSchemaName(schema)) fail("Invalid company schema");
  await runInCompany({ schema }, async () => {
    const pool = getPool();
    await pool.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await pool.query(`CREATE TABLE IF NOT EXISTS "${schema}"._crossy_migrations (name text PRIMARY KEY, hash text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    for (const { name, sql } of migrationFolders()) {
      const hash = crypto.createHash("sha256").update(sql).digest("hex");
      const { rows } = await pool.query<{ hash: string }>(`SELECT hash FROM "${schema}"._crossy_migrations WHERE name=$1`, [name]);
      if (rows[0]) continue;
      await transaction(async (tx) => {
        await tx.query(`SET LOCAL search_path TO "${schema}", public`);
        for (const statement of sql.split("--> statement-breakpoint")) if (statement.trim()) await tx.query(statement);
        await tx.query(`INSERT INTO "${schema}"._crossy_migrations(name,hash) VALUES($1,$2)`, [name, hash]);
      });
    }
  });
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24) || "company";

/** Creates a company: its schema, tables and company settings row. CEO only (checked by the caller). */
export async function createCompany(name: string, createdBy: string | null): Promise<Company> {
  const clean = String(name ?? "").trim();
  if (clean.length < 2 || clean.length > 80) fail("Company name must be 2 to 80 characters");
  const existing = await listCompanies();
  if (existing.some((c) => c.name.toLowerCase() === clean.toLowerCase())) fail("A company with this name already exists");
  let base = slug(clean);
  if (!/^[a-z]/.test(base)) base = "c_" + base;
  let schema = "co_" + base;
  for (let i = 2; existing.some((c) => c.schema === schema); i++) schema = `co_${base}_${i}`;
  const id = crypto.randomUUID();
  await migrateCompanySchema(schema);
  await runInCompany({ schema, companyName: clean }, () => initCompany(createdBy ?? "", clean));
  await getPool().query("INSERT INTO public.smarty_companies(id,name,schema_name,created_by) VALUES($1,$2,$3,$4)", [id, clean, schema, createdBy]);
  return { id, name: clean, schema, createdAt: new Date().toISOString() };
}

export async function renameCompany(id: string, name: string) {
  const clean = String(name ?? "").trim();
  if (clean.length < 2 || clean.length > 80) fail("Company name must be 2 to 80 characters");
  const c = (await listCompanies()).find((x) => x.id === id) ?? fail("Company not found", 404);
  await getPool().query("UPDATE public.smarty_companies SET name=$2 WHERE id=$1", [id, clean]);
  await runInCompany({ schema: c.schema }, async () => {
    await getPool().query(`UPDATE settings SET data = jsonb_set(data, '{name}', to_jsonb($1::text)) WHERE id='company'`, [clean]);
  });
}

// ── Roles ────────────────────────────────────────────────────────────────────────────

export async function setGlobalRole(userId: string, role: GlobalRole | null) {
  if (role) await getPool().query("INSERT INTO public.smarty_roles(user_id,role) VALUES($1,$2) ON CONFLICT (user_id) DO UPDATE SET role=EXCLUDED.role", [userId, role]);
  else await getPool().query("DELETE FROM public.smarty_roles WHERE user_id=$1", [userId]);
}

export async function setCompanyAccess(userId: string, companyId: string, role: "admin" | "member" | null) {
  if (role)
    await getPool().query(
      "INSERT INTO public.smarty_access(user_id,company_id,role) VALUES($1,$2,$3) ON CONFLICT (user_id,company_id) DO UPDATE SET role=EXCLUDED.role",
      [userId, companyId, role],
    );
  else await getPool().query("DELETE FROM public.smarty_access WHERE user_id=$1 AND company_id=$2", [userId, companyId]);
}

export async function accessRows(): Promise<{ userId: string; companyId: string; role: "admin" | "member" }[]> {
  const { rows } = await getPool().query<{ user_id: string; company_id: string; role: "admin" | "member" }>("SELECT user_id, company_id, role FROM public.smarty_access");
  return rows.map((r) => ({ userId: r.user_id, companyId: r.company_id, role: r.role }));
}

export async function globalRoleRows(): Promise<Map<string, GlobalRole>> {
  const { rows } = await getPool().query<{ user_id: string; role: GlobalRole }>("SELECT user_id, role FROM public.smarty_roles");
  return new Map(rows.map((r) => [r.user_id, r.role]));
}

export async function ceoIds(): Promise<string[]> {
  const { rows } = await getPool().query<{ user_id: string }>("SELECT user_id FROM public.smarty_roles WHERE role='ceo'");
  return rows.map((r) => r.user_id);
}
