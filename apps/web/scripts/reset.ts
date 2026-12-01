/**
 * Wipes the whole database (ERP data, users, sessions, invitations) — `npm run db:reset` — then
 * runs `npm run db:setup` to rebuild the tables and the OWNER_EMAIL owner account.
 *
 * Usage: npm run db:reset              (asks you to type the database host to confirm)
 *        npm run db:reset -- --yes     (no question; for when you are sure)
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

import { spawnSync } from "node:child_process";
import readline from "node:readline";
import pg from "pg";

/** Resolves with the typed line, or "" if input ends without one (never hangs or silently succeeds). */
function ask(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answered = false;
    rl.question(question, (a) => {
      answered = true;
      rl.close();
      resolve(a.trim());
    });
    rl.on("close", () => {
      if (!answered) resolve("");
    });
  });
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is missing from .env");
  const host = new URL(url).hostname;

  if (!process.argv.includes("--yes")) {
    console.log(`\n⚠  This permanently deletes EVERYTHING in the database at ${host}:`);
    console.log("   all transactions, ledger, parties, settings, users, sessions and invitations.");
    console.log("   Everyone (including the live site and desktop app) will have to sign in again.\n");
    const answer = await ask(`Type the database host to confirm (${host.split(".")[0]}…): `);
    if (!answer || (answer !== host && answer !== host.split(".")[0])) {
      console.log("✗ Not confirmed — nothing was deleted.");
      process.exit(1);
    }
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  console.log("→ Wiping database", host);
  await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await client.end();
  console.log("✓ Database is empty — rebuilding with db:setup…\n");
  const setup = spawnSync("npm", ["run", "db:setup"], { stdio: "inherit" });
  process.exit(setup.status ?? 1);
}

main().catch((e) => {
  console.error("✗", e.message ?? e);
  process.exit(1);
});
