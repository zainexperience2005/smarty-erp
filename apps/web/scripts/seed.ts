/**
 * Seeds a database with four mock companies for Smarty ERP:
 *   1. `npm run db:setup` against it (ERP schema, auth tables, OWNER_EMAIL as CEO)
 *   2. four companies, each in its own schema
 *   3. six months of realistic mock data in each (scripts/mock-data.ts), sized per company
 * Safe to re-run: companies that exist are reused and mock data loads once per company.
 * Only loopback databases are accepted unless SEED_ALLOW_REMOTE=1 is set.
 *
 * Usage: npm run db:seed                  (postgres://postgres:postgres@localhost:5433/crossy_dev)
 *        SEED_DATABASE_URL=... npm run db:seed
 *        npm run db:seed -- --fresh       (wipe the database first)
 *        npm run db:seed -- --demo-only   (also load the DEMO- groups; skip nothing)
 */
import { config } from "dotenv";
import { spawnSync } from "node:child_process";
import pg from "pg";

const url = process.env.SEED_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5433/crossy_dev";
if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname) && process.env.SEED_ALLOW_REMOTE !== "1")
  throw new Error("db:seed only seeds a local database (set SEED_ALLOW_REMOTE=1 to seed another one)");
// Set before loading .env files: dotenv never overrides a variable that is already set.
process.env.DATABASE_URL = url;
delete process.env.DATABASE_URL_UNPOOLED;
config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const COMPANIES = [
  { name: "Pixel Peak Studios", domain: "pixelpeak", projects: ["Skyline Rush", "Neon Drift", "Puzzle Pals"], scale: 1, city: "Islamabad" },
  { name: "Indus Interactive", domain: "indusinteractive", projects: ["River Raiders", "Desert Dash", "Truck Art Tycoon"], scale: 2.5, city: "Karachi" },
  { name: "Margalla Digital", domain: "margalladigital", projects: ["Trail Finder", "Hill Hopper", "Cloud Cafe"], scale: 1.5, city: "Islamabad" },
  { name: "Ravi Labs", domain: "ravilabs", projects: ["Kite Fight", "Old City Quest", "Chai Break"], scale: 0.5, city: "Lahore" },
] as const;

async function main() {
  const owner = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  if (!owner) throw new Error("OWNER_EMAIL is missing from .env");
  if (process.argv.includes("--fresh")) {
    const client = new pg.Client({ connectionString: url, ssl: url.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined });
    await client.connect();
    const { rows } = await client.query<{ nspname: string }>("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'co\\_%'");
    for (const r of rows) await client.query(`DROP SCHEMA "${r.nspname}" CASCADE`);
    await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await client.end();
    console.log("✓ wiped", new URL(url).pathname.slice(1), `(${rows.length} company schemas)`);
  }

  if (process.env.SEED_SKIP_SETUP !== "1") {
    const setup = spawnSync("npm", ["run", "db:setup"], { stdio: "inherit", env: process.env, shell: process.platform === "win32" });
    if (setup.status !== 0) process.exit(setup.status ?? 1);
  }

  const { getPool, runInCompany } = await import("../src/server/db");
  const { createCompany, listCompanies } = await import("../src/server/companies");
  const { runAction } = await import("../src/server/erp/engine");
  const { seedMock } = await import("./mock-data");
  const { rows } = await getPool().query<{ id: string }>(`SELECT id FROM "user" WHERE lower(email)=$1`, [owner]);
  if (!rows[0]) throw new Error("CEO account not found after setup");
  const ceo = rows[0].id;
  const date = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });

  // SEED_ONLY=<company name> seeds one company (run several in parallel against a remote database);
  // SEED_COMPANIES_ONLY=1 creates the companies without data.
  for (const profile of COMPANIES.filter((c) => !process.env.SEED_ONLY || c.name === process.env.SEED_ONLY)) {
    const existing = (await listCompanies()).find((c) => c.name === profile.name);
    const company = existing ?? (await createCompany(profile.name, ceo));
    console.log(`→ ${company.name} (${company.schema})`);
    if (process.env.SEED_COMPANIES_ONLY === "1") continue;
    await runInCompany({ schema: company.schema, companyId: company.id, companyName: company.name, userId: ceo, role: "ceo" }, async () => {
      if (process.argv.includes("--demo-only"))
        for (let group = 0; group < 6; group++) await runAction(ceo, { action: "demoStep", group, date });
      await seedMock(ceo, date, (line) => console.log("  " + line), { ...profile, projects: [...profile.projects] });
      const counts = await getPool().query<{ documents: number; parties: number; ledger: number }>(
        "SELECT (SELECT count(*) FROM documents) documents, (SELECT count(*) FROM parties) parties, (SELECT count(*) FROM ledger) ledger",
      );
      console.log("  ✓ seeded", counts.rows[0]);
    });
  }
  await getPool().end();
}

main().catch((e) => {
  console.error("✗", e.message ?? e);
  process.exit(1);
});
