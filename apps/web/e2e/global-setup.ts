import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { config } from "dotenv";
import pg from "pg";
import { E2E_DATABASE_URL } from "../playwright.config";

/**
 * Seeds the disposable e2e database (setup + demo data, wiped first) and signs in its owner by
 * writing a Better Auth session row and the matching signed cookie. Loopback databases only.
 */
export default async function globalSetup() {
  config({ path: ".env.local", quiet: true });
  config({ path: ".env", quiet: true });
  if (!["localhost", "127.0.0.1"].includes(new URL(E2E_DATABASE_URL).hostname)) throw new Error("The print check only runs on a local database");
  const secret = process.env.BETTER_AUTH_SECRET;
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!secret || !owner) throw new Error("Set BETTER_AUTH_SECRET and OWNER_EMAIL (a @gamivision.com address)");

  const seed = spawnSync("npm", ["run", "db:seed", "--", "--fresh"], { stdio: "inherit", env: { ...process.env, SEED_DATABASE_URL: E2E_DATABASE_URL } });
  if (seed.status !== 0) throw new Error("Seeding the e2e database failed");

  const db = new pg.Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM "user" WHERE lower(email)=$1`, [owner]);
  const token = crypto.randomBytes(24).toString("base64url");
  await db.query(
    `INSERT INTO "session"(id, token, "userId", "expiresAt", "createdAt", "updatedAt", "userAgent") VALUES($1,$2,$3,now()+interval '2 hours',now(),now(),'print-check')`,
    [crypto.randomUUID(), token, rows[0].id],
  );
  await db.end();
  const value = encodeURIComponent(`${token}.${crypto.createHmac("sha256", secret).update(token).digest("base64")}`);
  fs.mkdirSync("e2e/.auth", { recursive: true });
  fs.writeFileSync("e2e/.auth/state.json", JSON.stringify({
    cookies: [{ name: "crossy-erp.session_token", value, domain: "localhost", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }],
    origins: [],
  }));
}
