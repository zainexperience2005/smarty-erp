import "server-only";
import crypto from "node:crypto";
import { getPool } from "./db";
import { ValidationError } from "./erp/money";
import { auditUsers, forgetUser, isOwner, setRole, type Company } from "./erp/engine";
import { getAuth, isCompanyEmail, normalizeEmail } from "./auth";
import { mailError, sendInviteEmail } from "./mail";
import { lastLogins, notifySafely, type LoginEvent } from "./activity";

export type Role = "owner" | "member";
export type UserRow = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  createdAt: string;
  role: Role;
  original: boolean;
  googleLinked: boolean;
  lastLoginMethod: string | null;
  lastLogin: LoginEvent | null;
};
export type InviteRow = { id: string; email: string; role: Role; status: "pending" | "accepted" | "cancelled" | "locked" | "expired"; created: string; expires: string; invitedBy: string };
export type InviteResult = { email: string; emailSent: boolean; error?: string; link?: string; code?: string };

type AuthUser = { id: string; name: string; email: string; image?: string | null; createdAt: Date | string; lastLoginMethod?: string | null };
type InviteDb = { id: string; email: string; role: Role; code_hash: string; attempts: number; status: string; invited_by: string; created: string; expires: string };

const INVITE_HOURS = 48;
const MAX_ATTEMPTS = 5;

const invalid = (message: string, status = 400): never => {
  throw new ValidationError(message, status);
};

const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const secret = () => process.env.BETTER_AUTH_SECRET ?? "";
/** The code is bound to its invitation and the app secret, so a leaked table row cannot be brute-forced offline. */
const codeHash = (inviteId: string, code: string) => crypto.createHmac("sha256", secret()).update(`${inviteId}:${code}`).digest("hex");
const sameHash = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

const roleOf = (v: unknown): Role => (v === "owner" || v === "member" ? v : invalid("Role must be Owner or Member"));
const appUrl = () => (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/+$/, "");

async function company(): Promise<Company> {
  const row = (await getPool().query<{ data: Company }>("SELECT data FROM settings WHERE id='company'")).rows[0];
  if (!row) return invalid("The ERP has not been set up yet", 503);
  return row.data;
}

async function nameOf(userId: string) {
  const ctx = await getAuth().$context;
  const u = (await ctx.internalAdapter.findUserById(userId)) as AuthUser | null;
  return u?.name || u?.email || "The owner";
}

// ── Lists ────────────────────────────────────────────────────────────────────────────

export async function listUsers(): Promise<{ users: UserRow[]; invitations: InviteRow[] }> {
  const config = await company();
  const ctx = await getAuth().$context;
  const users = (await ctx.internalAdapter.listUsers(500, 0, { field: "createdAt", direction: "asc" })) as AuthUser[];
  const logins = await lastLogins();
  const rows = await Promise.all(
    users.map(async (u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      image: u.image ?? null,
      createdAt: new Date(u.createdAt).toISOString(),
      role: (isOwner(config, u.id) ? "owner" : "member") as Role,
      original: u.id === config.owner,
      googleLinked: (await ctx.internalAdapter.findAccounts(u.id)).some((a) => a.providerId === "google"),
      lastLoginMethod: u.lastLoginMethod ?? null,
      lastLogin: logins.get(u.id) ?? null,
    })),
  );
  const names = new Map(users.map((u) => [u.id, u.name || u.email]));
  const invites = (
    await getPool().query<InviteDb>(
      "SELECT * FROM invitations WHERE status IN ('pending','locked') OR created > now() - interval '30 days' ORDER BY created DESC LIMIT 200",
    )
  ).rows;
  const now = Date.now();
  return {
    users: rows,
    invitations: invites.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      status: i.status === "pending" && Date.parse(i.expires) < now ? "expired" : (i.status as InviteRow["status"]),
      created: i.created,
      expires: i.expires,
      invitedBy: names.get(i.invited_by) ?? "Former user",
    })),
  };
}

// ── Invitations (owner) ───────────────────────────────────────────────────────────────

/** New link token + code for an invitation row; returns the plain values once, for the email. */
async function issue(inviteId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const expires = new Date(Date.now() + INVITE_HOURS * 3600_000);
  return { token, code, expires, tokenHash: sha256(token), codeHash: codeHash(inviteId, code) };
}

async function deliver(actor: string, inviteId: string, email: string, role: Role, token: string, code: string, expires: Date): Promise<InviteResult> {
  const link = `${appUrl()}/invite/${token}`;
  try {
    await sendInviteEmail({ to: email, role, link, code, inviter: await nameOf(actor), expires });
    return { email, emailSent: true };
  } catch (e) {
    // The invite still works: the owner can pass the link and code on personally.
    console.error("Invite email failed:", mailError(e));
    await auditUsers(actor, "Invitation email failed", `${email}: ${mailError(e)}`).catch(() => undefined);
    await notifySafely([actor], { kind: "invite", title: `Invitation email to ${email} was not sent`, body: mailError(e) + ". Share the link and code from the Users tab, or resend.", link: "/app/settings/users" });
    return { email, emailSent: false, error: mailError(e), link, code };
  }
}

export async function invite(actor: string, input: { email?: unknown; role?: unknown }): Promise<InviteResult> {
  const email = normalizeEmail(input.email);
  const role = roleOf(input.role);
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || !isCompanyEmail(email)) invalid("Enter a valid email address");
  const ctx = await getAuth().$context;
  if (await ctx.internalAdapter.findUserByEmail(email)) invalid("This person already has access. Change their role in the users list instead.");

  const id = crypto.randomUUID();
  const t = await issue(id);
  const pool = getPool();
  // One live invitation per email: a new invite replaces any earlier one.
  await pool.query("UPDATE invitations SET status='cancelled' WHERE email=$1 AND status IN ('pending','locked')", [email]);
  await pool.query("INSERT INTO invitations(id,email,role,token_hash,code_hash,invited_by,expires) VALUES($1,$2,$3,$4,$5,$6,$7)", [
    id,
    email,
    role,
    t.tokenHash,
    t.codeHash,
    actor,
    t.expires.toISOString(),
  ]);
  await auditUsers(actor, "Invited user", `${email} as ${role === "owner" ? "Owner" : "Member"}`);
  return deliver(actor, id, email, role, t.token, t.code, t.expires);
}

/** New link, new code, fresh 48 hours and attempts. The previous email stops working. */
export async function resendInvite(actor: string, inviteId: unknown): Promise<InviteResult> {
  const pool = getPool();
  const row = (await pool.query<InviteDb>("SELECT * FROM invitations WHERE id=$1", [String(inviteId ?? "")])).rows[0];
  if (!row) return invalid("Invitation not found", 404);
  if (row.status === "accepted") invalid("This invitation was already accepted");
  const ctx = await getAuth().$context;
  if (await ctx.internalAdapter.findUserByEmail(row.email)) invalid("This person already has access");
  const t = await issue(row.id);
  await pool.query("UPDATE invitations SET token_hash=$2, code_hash=$3, expires=$4, attempts=0, status='pending', invited_by=$5 WHERE id=$1", [
    row.id,
    t.tokenHash,
    t.codeHash,
    t.expires.toISOString(),
    actor,
  ]);
  await auditUsers(actor, "Resent invitation", row.email);
  return deliver(actor, row.id, row.email, row.role, t.token, t.code, t.expires);
}

export async function cancelInvite(actor: string, inviteId: unknown) {
  const { rows } = await getPool().query<{ email: string }>(
    "UPDATE invitations SET status='cancelled' WHERE id=$1 AND status IN ('pending','locked') RETURNING email",
    [String(inviteId ?? "")],
  );
  if (!rows[0]) invalid("Invitation not found or already closed");
  await auditUsers(actor, "Cancelled invitation", rows[0].email);
  return { email: rows[0].email };
}

// ── Invitations (invitee, no session) ─────────────────────────────────────────────────

async function byToken(token: unknown) {
  const t = String(token ?? "");
  if (t.length < 20 || t.length > 100) return undefined;
  return (await getPool().query<InviteDb>("SELECT * FROM invitations WHERE token_hash=$1", [sha256(t)])).rows[0];
}

const closedMessage = (row: InviteDb | undefined): string | null => {
  if (!row || row.status === "cancelled") return "This invitation link is not valid. Ask an owner to send a new one.";
  if (row.status === "accepted") return "This invitation was already used. Sign in with Google.";
  if (row.status === "locked") return "Too many wrong codes. Ask an owner to resend the invitation.";
  if (Date.parse(row.expires) < Date.now()) return "This invitation has expired. Ask an owner to resend it.";
  return null;
};

/** What the invite page shows before the code is entered. */
export async function inviteInfo(token: unknown) {
  const row = await byToken(token);
  const closed = closedMessage(row);
  if (closed) return { ok: false as const, error: closed, accepted: row?.status === "accepted" };
  return { ok: true as const, email: row!.email, role: row!.role, expires: row!.expires, inviter: await nameOf(row!.invited_by) };
}

/** Checks the 6-digit code; on success the account is created so the person can sign in with Google. */
export async function acceptInvite(token: unknown, code: unknown) {
  const row = await byToken(token);
  const closed = closedMessage(row);
  if (closed) invalid(closed, 410);
  const digits = String(code ?? "").trim();
  if (!/^\d{6}$/.test(digits)) invalid("Enter the 6-digit code from the email");

  if (!sameHash(codeHash(row!.id, digits), row!.code_hash)) {
    const { rows } = await getPool().query<{ attempts: number }>(
      "UPDATE invitations SET attempts=attempts+1, status=CASE WHEN attempts+1 >= $2 THEN 'locked' ELSE status END WHERE id=$1 RETURNING attempts",
      [row!.id, MAX_ATTEMPTS],
    );
    const left = MAX_ATTEMPTS - Number(rows[0]?.attempts ?? MAX_ATTEMPTS);
    return invalid(left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} left.` : "Too many wrong codes. Ask an owner to resend the invitation.");
  }

  // Claim the invitation first so it can only ever be used once.
  const claimed = await getPool().query("UPDATE invitations SET status='accepted', accepted=now() WHERE id=$1 AND status='pending'", [row!.id]);
  if (!claimed.rowCount) invalid("This invitation was already used. Sign in with Google.", 410);

  const ctx = await getAuth().$context;
  let user = (await ctx.internalAdapter.findUserByEmail(row!.email))?.user as AuthUser | undefined;
  if (!user) {
    const local = row!.email.split("@")[0].replace(/[._-]+/g, " ");
    const name = local.replace(/\b\w/g, (c) => c.toUpperCase());
    user = (await ctx.internalAdapter.createUser({ email: row!.email, name, emailVerified: true }, { method: "admin" } as never)) as AuthUser;
  }
  if (row!.role === "owner") await setRole(row!.invited_by, user.id, "owner", row!.email, { viaInvite: true });
  await auditUsers(user.id, "Accepted invitation", `${row!.email} as ${row!.role === "owner" ? "Owner" : "Member"}`);
  const config = await company();
  await notifySafely([config.owner, ...(config.owners ?? [])], {
    kind: "users",
    title: `${row!.email} joined Smarty ERP`,
    body: `Accepted the invitation as ${row!.role === "owner" ? "Owner" : "Member"}.`,
    link: "/app/settings/users",
  });
  return { email: row!.email };
}

// ── Users (owner) ─────────────────────────────────────────────────────────────────────

export async function changeRole(actor: string, target: unknown, role: unknown) {
  const id = String(target ?? "");
  const r = roleOf(role);
  if (id === actor && r === "member") invalid("You can't remove your own Owner role. Ask another owner.");
  const ctx = await getAuth().$context;
  const user = (await ctx.internalAdapter.findUserById(id)) as AuthUser | null;
  if (!user) return invalid("User not found", 404);
  await setRole(actor, id, r, user.email);
  await notifySafely([id], {
    kind: "users",
    title: r === "owner" ? "You are now an Owner" : "Your role changed to Member",
    body: r === "owner" ? "You can approve, delete, restore and manage users." : "You can create and post transactions. Owner tools are no longer available.",
    link: "/app/homepage",
  });
  return { email: user.email, role: r };
}

/** Removes access: deletes the account and signs it out everywhere. ERP records are kept. */
export async function removeUser(actor: string, target: unknown) {
  const id = String(target ?? "");
  if (id === actor) invalid("You can't remove yourself");
  const ctx = await getAuth().$context;
  const user = (await ctx.internalAdapter.findUserById(id)) as AuthUser | null;
  if (!user) return invalid("User not found", 404);
  await forgetUser(actor, id, user.email);
  await ctx.internalAdapter.deleteUserSessions(id);
  await ctx.internalAdapter.deleteUser(id);
  return { email: user.email };
}
