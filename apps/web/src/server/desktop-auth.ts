import "server-only";
import crypto from "node:crypto";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";

/**
 * Sign-in for the Mac desktop app. Google refuses OAuth inside embedded web views, so:
 *  1. the app calls /desktop/begin → gets a request id, a private secret and a short code;
 *  2. it opens /desktop-auth/<id> in the system browser (the app intercepts that navigation);
 *  3. there the person signs in with Google, checks the code matches the app, and approves;
 *  4. the app polls /desktop/poll with its secret and receives its own session cookie.
 * The secret never leaves the app, so an approved request can only be redeemed by the window
 * that started it; the matching code stops someone tricking a user into approving theirs.
 */

const TTL_MS = 10 * 60_000;
const prefix = "desktop-login:";
type Pending = { secretHash: string; code: string; status: "pending" | "approved"; userId?: string };

const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const cleanId = (v: unknown) => {
  const id = String(v ?? "");
  return /^[A-Za-z0-9_-]{16,64}$/.test(id) ? id : "";
};
function shortCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const c = Array.from(crypto.randomBytes(6), (b) => alphabet[b % alphabet.length]).join("");
  return `${c.slice(0, 3)}-${c.slice(3)}`;
}

type Ctx = { context: { internalAdapter: { findVerificationValue: (id: string) => Promise<{ value: string; expiresAt: Date } | null> } } };
async function load(ctx: Ctx, id: string) {
  if (!id) return null;
  const row = await ctx.context.internalAdapter.findVerificationValue(prefix + id);
  if (!row) return null;
  if (new Date(row.expiresAt).getTime() < Date.now()) return { expired: true as const };
  return { expired: false as const, data: JSON.parse(row.value) as Pending };
}

export const desktopAuth = (opts: { isAllowedEmail: (email: string) => boolean }) =>
  ({
    id: "crossy-desktop-auth",
    endpoints: {
      desktopBegin: createAuthEndpoint("/desktop/begin", { method: "POST" }, async (ctx) => {
        const id = crypto.randomBytes(18).toString("base64url");
        const secret = crypto.randomBytes(32).toString("base64url");
        const code = shortCode();
        const value: Pending = { secretHash: sha256(secret), code, status: "pending" };
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: prefix + id,
          value: JSON.stringify(value),
          expiresAt: new Date(Date.now() + TTL_MS),
        });
        return ctx.json({ id, secret, code, url: `${ctx.context.baseURL.replace(/\/api\/auth$/, "")}/desktop-auth/${id}` });
      }),

      desktopInfo: createAuthEndpoint("/desktop/info", { method: "GET" }, async (ctx) => {
        const r = await load(ctx, cleanId(ctx.query?.id));
        if (!r) return ctx.json({ status: "invalid" as const });
        if (r.expired) return ctx.json({ status: "expired" as const });
        return ctx.json({ status: r.data.status, code: r.data.code });
      }),

      desktopApprove: createAuthEndpoint("/desktop/approve", { method: "POST", use: [sessionMiddleware] }, async (ctx) => {
        const id = cleanId((ctx.body as { id?: unknown } | undefined)?.id);
        const user = ctx.context.session.user;
        if (!opts.isAllowedEmail(user.email)) throw new APIError("FORBIDDEN", { message: "This account is not allowed to sign in" });
        const r = await load(ctx, id);
        if (!r || r.expired) throw new APIError("BAD_REQUEST", { message: "This desktop sign-in request has expired. Start again in the app." });
        if (r.data.status !== "pending") throw new APIError("BAD_REQUEST", { message: "This request was already approved." });
        await ctx.context.internalAdapter.updateVerificationByIdentifier(prefix + id, {
          value: JSON.stringify({ ...r.data, status: "approved", userId: user.id } satisfies Pending),
        });
        return ctx.json({ ok: true });
      }),

      desktopPoll: createAuthEndpoint("/desktop/poll", { method: "POST" }, async (ctx) => {
        const body = (ctx.body ?? {}) as { id?: unknown; secret?: unknown };
        const id = cleanId(body.id);
        const r = await load(ctx, id);
        if (!r) return ctx.json({ status: "invalid" as const });
        if (r.expired) return ctx.json({ status: "expired" as const });
        const given = sha256(String(body.secret ?? ""));
        if (given.length !== r.data.secretHash.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(r.data.secretHash))) {
          return ctx.json({ status: "invalid" as const });
        }
        if (r.data.status !== "approved" || !r.data.userId) return ctx.json({ status: "pending" as const });

        // One use only: remove the request before issuing the session.
        await ctx.context.internalAdapter.deleteVerificationByIdentifier(prefix + id);
        const user = await ctx.context.internalAdapter.findUserById(r.data.userId);
        if (!user || !opts.isAllowedEmail(user.email)) return ctx.json({ status: "invalid" as const });
        const session = await ctx.context.internalAdapter.createSession(user.id);
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ status: "approved" as const });
      }),
    },
    rateLimit: [
      { pathMatcher: (p: string) => p === "/desktop/begin", window: 60, max: 10 },
      { pathMatcher: (p: string) => p === "/desktop/poll", window: 60, max: 90 },
    ],
  }) satisfies BetterAuthPlugin;
