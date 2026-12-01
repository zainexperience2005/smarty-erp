/**
 * One-command database setup for Crossy ERP (safe to re-run):
 *   1. applies ERP migrations from ./drizzle (tracked + checksum-verified)
 *   2. creates / updates Better Auth tables
 *   3. removes stored password logins (sign-in is Google-only, added emails only)
 *   4. creates the owner user from OWNER_EMAIL / OWNER_NAME (Google attaches on first sign-in;
 *      other people are added by the owner in Settings → Users)
 *   5. makes OWNER_EMAIL the ERP owner (claims a new installation, or transfers an existing one)
 *   6. lists who can sign in (everyone else joins through an email invitation in the Users tab)
 *
 * Usage: npm run db:setup
 * Existing installations: npm run db:setup -- --migrate-only (ERP schema only)
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getAuth, isCompanyEmail } from "../src/server/auth";
import { ensurePlatformTables, listCompanies, migrateCompanySchema, setGlobalRole } from "../src/server/companies";
import { getPool, transaction } from "../src/server/db";

async function migrate() {
  const pool = getPool();
  await pool.query("CREATE TABLE IF NOT EXISTS _crossy_migrations (name text PRIMARY KEY, hash text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
  const dir = path.resolve("drizzle");
  const folders = fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isDirectory()).sort();
  // The migrations were squashed into baseline + erp_controls on 2026-11-30. A database built with the
  // old ones has their names recorded and would fail on "already exists": say what to do instead.
  const known = (await pool.query<{ name: string }>("SELECT name FROM _crossy_migrations WHERE name ~ '^[0-9]{14}_'")).rows.map((r) => r.name);
  if (known.length && !known.some((name) => folders.includes(name)))
    throw new Error("This database was built with the migrations from before the 2026-11-30 squash. Rebuild it: npm run db:reset (or npm run db:seed -- --fresh for a local Docker database).");
  for (const name of folders) {
    const sql = fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8");
    const hash = crypto.createHash("sha256").update(sql).digest("hex");
    const { rows } = await pool.query<{ hash: string }>("SELECT hash FROM _crossy_migrations WHERE name=$1", [name]);
    if (rows[0]) {
      if (rows[0].hash !== hash) throw new Error("An applied migration was changed: " + name);
      continue;
    }
    await transaction(async (tx) => {
      for (const statement of sql.split("--> statement-breakpoint")) if (statement.trim()) await tx.query(statement);
      await tx.query("INSERT INTO _crossy_migrations(name,hash) VALUES($1,$2)", [name, hash]);
    });
    console.log("✓ applied", name);
  }
}

async function main() {
  if (process.argv.includes("--migrate-only")) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing");
    console.log("→ ERP schema");
    try {
      await migrate();
      await ensurePlatformTables();
      for (const c of await listCompanies()) await migrateCompanySchema(c.schema);
    } finally {
      await getPool().end();
    }
    return;
  }
  const email = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  const name = process.env.OWNER_NAME?.trim() || "Owner";
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing from .env");
  if (!process.env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is missing from .env");
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) console.warn("! GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are missing: nobody can sign in until they are set");
  if (!email) throw new Error("OWNER_EMAIL is missing from .env");
  if (!isCompanyEmail(email)) throw new Error("OWNER_EMAIL must be a valid email address");

  console.log("→ ERP schema");
  await migrate();

  console.log("→ Auth tables");
  const ctx = await getAuth().$context;
  await ctx.runMigrations();

  console.log("→ Password sign-in removed");
  // Google is the only sign-in method: drop any stored password logins from before.
  const removed = await getPool().query(`DELETE FROM "account" WHERE "providerId" = 'credential'`);
  console.log(removed.rowCount ? `✓ removed ${removed.rowCount} stored password login(s)` : "✓ none stored");

  console.log("→ Owner account");
  let user = await ctx.internalAdapter.findUserByEmail(email);
  if (!user) {
    // No password: Google is attached on the owner's first sign-in.
    await ctx.internalAdapter.createUser({ email, name, emailVerified: true }, { method: "admin" });
    console.log("✓ created owner", email, "— sign in with Google");
    user = await ctx.internalAdapter.findUserByEmail(email);
  } else console.log("✓ owner already exists", email);

  console.log("→ Companies and roles");
  await ensurePlatformTables();
  for (const c of await listCompanies()) await migrateCompanySchema(c.schema);
  await setGlobalRole(user!.user.id, "ceo");
  console.log("✓ CEO:", email);

  console.log("→ Access");
  for (const u of await ctx.internalAdapter.listUsers(1000)) console.log("  can sign in:", u.email);

  console.log("✓ ready");
  await getPool().end();
}

main().catch((e) => {
  console.error("✗", e.message ?? e);
  process.exit(1);
});
