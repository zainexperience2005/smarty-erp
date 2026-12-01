import pg from "pg";
import crypto from "node:crypto";
import fs from "node:fs";
import { chromium } from "playwright";
const env = Object.fromEntries(fs.readFileSync(".env", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")]; }));
const B = "https://smarty-erp-zain.vercel.app"; const out = process.argv[2];
const db = new pg.Client({ connectionString: env.DATABASE_URL.replace("sslmode=require", "sslmode=verify-full") });
await db.connect();
const { rows } = await db.query(`SELECT id FROM public."user" WHERE lower(email)=$1`, [env.OWNER_EMAIL.toLowerCase()]);
const token = crypto.randomBytes(24).toString("base64url"); const sid = crypto.randomUUID();
await db.query(`INSERT INTO public."session"(id, token, "userId", "expiresAt", "createdAt", "updatedAt", "userAgent") VALUES($1,$2,$3,now()+interval '15 minutes',now(),now(),'ui-check')`, [sid, token, rows[0].id]);
const value = encodeURIComponent(`${token}.${crypto.createHmac("sha256", env.BETTER_AUTH_SECRET).update(token).digest("base64")}`);
const b = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch());
const errs = [];
try {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([{ name: "__Secure-crossy-erp.session_token", value, domain: "smarty-erp-zain.vercel.app", path: "/", httpOnly: true, secure: true, sameSite: "Lax" }]);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(p.url() + " " + e.message));
  for (const path of process.argv.slice(3)) {
    await p.goto(B + "/app/" + path, { waitUntil: "networkidle", timeout: 90000 }).catch(() => {}); await p.waitForTimeout(2000);
    const text = await p.locator("body").innerText().catch(() => "");
    if (/Something went wrong|Application error/i.test(text)) errs.push("ERROR TEXT on " + path);
    await p.screenshot({ path: `${out}/${path.replace(/\//g, "_")}.png`, timeout: 90000 });
  }
  console.log("errors", errs);
} finally { await b.close(); await db.query(`DELETE FROM public."session" WHERE id=$1`, [sid]); await db.end(); }
