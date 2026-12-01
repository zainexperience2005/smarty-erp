import "server-only";
import { getPool, runInCompany } from "./db";
import { mailError, sendAccessRequestEmail } from "./mail";

const appUrl = () => (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");

/**
 * Someone signed in with Google but their email was never added. Record it (shown to the CEO in
 * Manage users) and email the CEOs and OWNER_EMAIL, at most once an hour per email address.
 */
export async function reportUnknownSignIn(email: string, name?: string | null) {
  await runInCompany({}, async () => {
    const pool = getPool();
    const recent = await pool.query("SELECT 1 FROM public.smarty_signin_attempts WHERE email=$1 AND at > now() - interval '1 hour' LIMIT 1", [email]);
    await pool.query("INSERT INTO public.smarty_signin_attempts(email) VALUES($1)", [email]);
    if (recent.rowCount) return;
    const { rows } = await pool.query<{ email: string }>(
      `SELECT u.email FROM public.smarty_roles r JOIN public."user" u ON u.id = r.user_id WHERE r.role='ceo'`,
    );
    const to = [...new Set([...rows.map((r) => r.email), (process.env.OWNER_EMAIL ?? "").split(",")[0].trim().toLowerCase()].filter(Boolean))];
    const when = new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }) + " PKT";
    try {
      await sendAccessRequestEmail({ to, email, name: name ?? undefined, when, link: `${appUrl()}/app/users/requests` });
    } catch (e) {
      console.error("Access request email failed:", mailError(e));
    }
  });
}

export type SignInAttempt = { email: string; at: string; count: number };

/** Recent refused sign-ins, newest first (for the CEO's Manage users page). */
export async function recentSignInAttempts(): Promise<SignInAttempt[]> {
  const { rows } = await getPool().query<{ email: string; at: string; count: number }>(
    `SELECT a.email, max(a.at) AS at, count(*)::int AS count FROM public.smarty_signin_attempts a
     WHERE a.at > now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM public."user" u WHERE lower(u.email)=a.email)
     GROUP BY a.email ORDER BY max(a.at) DESC LIMIT 50`,
  );
  return rows;
}
