import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { setPool } from "@/server/db";

/** Fresh schema on a disposable Postgres (TEST_DATABASE_URL), migrations applied from ./drizzle. */
export async function freshDatabase() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5433/erp_test";
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  const dir = path.resolve(__dirname, "../drizzle");
  for (const folder of fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isDirectory()).sort()) {
    const sql = fs.readFileSync(path.join(dir, folder, "migration.sql"), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) if (statement.trim()) await admin.query(statement);
  }
  await admin.end();
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  setPool(pool as never);
  return pool;
}
