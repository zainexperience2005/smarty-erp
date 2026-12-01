import "server-only";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { lastLoginMethod } from "better-auth/plugins";
import { recordLogin } from "./activity";
import { enterTenant, getPool, type CompanyRole } from "./db";
import { desktopAuth } from "./desktop-auth";
import { reportUnknownSignIn } from "./access-requests";

/**
 * No email-domain restriction: any Google account may sign in, but only if the CEO or an admin
 * has added its email in Manage users (a user row exists). Everyone else is refused.
 */
export const normalizeEmail = (email: unknown) => String(email ?? "").trim().toLowerCase();
export const isCompanyEmail = (email: unknown) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));

/** The original owner (OWNER_EMAIL in .env / Vercel). `npm run db:setup` makes this user the ERP owner. */
export const ownerEmail = () => normalizeEmail(process.env.OWNER_EMAIL);

/**
 * Who may sign in: a Google account whose email has a user row. Rows are created only by
 * `npm run db:setup` (the CEO) and by the CEO / an admin in Manage users; removing access deletes
 * the row. Sign-ups from Google are refused in the user create hook below.
 */
export const isAllowedEmail = isCompanyEmail;

const trustedOrigins = [process.env.BETTER_AUTH_URL, ...(process.env.TRUSTED_ORIGINS ?? "").split(",")]
  .map((o) => o?.trim())
  .filter((o): o is string => !!o);

const forbidden = () => new APIError("FORBIDDEN", { message: "This account is not allowed to sign in" });

export function buildAuthOptions(overrides: Partial<BetterAuthOptions> = {}): BetterAuthOptions {
  return {
    appName: "Smarty ERP",
    database: getPool() as never,
    trustedOrigins,
    // Google is the only way in: no passwords are stored or accepted.
    emailAndPassword: { enabled: false },
    socialProviders: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID ?? "",
        clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
        prompt: "select_account",
        // Accounts are never created by signing in: the user create hook below refuses every
        // sign-up that comes from Google (and reports it), so only added emails get in.
        // Keep each user's name and photo in sync with their Google profile.
        overrideUserInfoOnSignIn: true,
      },
    },
    account: {
      // The owner's/added users' rows already exist: attach Google to them on first sign-in.
      accountLinking: { enabled: true, trustedProviders: ["google"] },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const path = ctx?.path ?? "";
            // A Google sign-in for an email nobody added: refuse, report it to the CEO, and the
            // login page shows "contact your admin". Users are created only by setup / Manage users.
            const isOwnerEmail = normalizeEmail(user.email) === ownerEmail();
            if (!isOwnerEmail && (path.startsWith("/callback") || path.startsWith("/sign-in") || path.startsWith("/desktop"))) {
              await reportUnknownSignIn(normalizeEmail(user.email), user.name).catch((e) => console.error("Sign-in report failed:", e));
              throw new APIError("FORBIDDEN", { code: "not_added", message: "This account has not been added. Contact your admin." });
            }
            if (!isAllowedEmail(user.email)) throw forbidden();
            return { data: { ...user, email: normalizeEmail(user.email) } };
          },
        },
      },
      session: {
        create: {
          // Backstop: never issue a session to an account without a valid email.
          before: async (session) => {
            // Read straight from the table: this hook can run without an endpoint context.
            const { rows } = await getPool().query<{ email: string }>('SELECT email FROM "user" WHERE id=$1', [session.userId]);
            if (!rows[0] || !isAllowedEmail(rows[0].email)) throw forbidden();
          },
          // Login activity: method, device and place for every sign-in.
          after: async (session, ctx) => {
            const path = ctx?.path ?? "";
            const method = path === "/desktop/poll" ? "desktop" : path.startsWith("/callback/") ? "google" : path.replace(/^\//, "") || "unknown";
            await recordLogin({
              userId: session.userId,
              method,
              userAgent: (session as { userAgent?: string | null }).userAgent,
              ip: (session as { ipAddress?: string | null }).ipAddress,
              headers: ctx?.request?.headers ?? (ctx?.headers as Headers | undefined),
            });
          },
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // refresh daily while in use
      cookieCache: { enabled: true, maxAge: 5 * 60 }, // avoid a database hit on every request
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 120,
      customRules: { "/sign-in/social": { window: 60, max: 10 } },
    },
    advanced: { cookiePrefix: "crossy-erp" },
    plugins: [
      desktopAuth({ isAllowedEmail }),
      // Stores user.lastLoginMethod ("google" / "desktop") and a cookie the login page can read.
      lastLoginMethod({
        storeInDatabase: true,
        cookieName: "crossy-erp.last_login_method",
        customResolveMethod: (ctx) => (ctx.path === "/desktop/poll" ? "desktop" : null),
      }),
      nextCookies(),
    ],
    ...overrides,
  };
}

const globalForAuth = globalThis as unknown as { __crossyAuth?: ReturnType<typeof betterAuth> };
export function getAuth() {
  if (!globalForAuth.__crossyAuth) globalForAuth.__crossyAuth = betterAuth(buildAuthOptions());
  return globalForAuth.__crossyAuth;
}

export type SessionUser = { id: string; name: string; email: string; role?: CompanyRole; companyId?: string; companyName?: string };

/**
 * Validates the session for an API request and puts the request into the user's chosen company
 * (cookie `smarty-company`). Returns null when signed out or access was removed.
 */
export function getSessionUser(headers: Headers): Promise<SessionUser | null> {
  // Synchronously, before any await, so the caller's continuation inherits the company context.
  const store = enterTenant();
  return sessionUser(headers, store);
}

async function sessionUser(headers: Headers, store: ReturnType<typeof enterTenant>): Promise<SessionUser | null> {
  const auth = getAuth();
  const session = await auth.api.getSession({ headers });
  if (!session?.user || !isAllowedEmail(session.user.email)) return null;
  // The session cookie cache can be up to 5 minutes old: confirm the user still has access.
  const ctx = await auth.$context;
  if (!(await ctx.internalAdapter.findUserById(session.user.id))) return null;
  const { globalRole, selectCompany, setGlobalRole } = await import("./companies");
  let company = await selectCompany(store, session.user.id, headers);
  // OWNER_EMAIL is the CEO: their first sign-in gives them the role if setup has not.
  if (!company && normalizeEmail(session.user.email) === ownerEmail() && !(await globalRole(session.user.id))) {
    await setGlobalRole(session.user.id, "ceo");
    company = await selectCompany(store, session.user.id, headers);
  }
  // No company yet (a new CEO before creating one): ERP data is unavailable, sign-in still works.
  if (!company) store.schema = "no_company";
  return { id: session.user.id, name: session.user.name, email: session.user.email, role: company?.role, companyId: company?.id, companyName: company?.name };
}
