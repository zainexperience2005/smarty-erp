import "server-only";
import crypto from "node:crypto";
import { getPool } from "./db";

// ── Devices & places ──────────────────────────────────────────────────────────────────

export type LoginMethod = "google" | "desktop" | string;
export const METHOD_LABEL: Record<string, string> = { google: "Google (web)", desktop: "Google via desktop app" };

/** "Chrome on macOS", "Safari on iPhone", "Smarty ERP for Mac" … from a user-agent string. */
export function describeDevice(ua: string | null | undefined): string {
  const s = ua ?? "";
  if (!s) return "Unknown device";
  if (s.includes("CrossyERPDesktop")) return /windows/i.test(s) ? "Smarty ERP for Windows" : "Smarty ERP for Mac";
  const os = /iPhone/.test(s)
    ? "iPhone"
    : /iPad/.test(s)
      ? "iPad"
      : /Android/.test(s)
        ? "Android"
        : /Windows/.test(s)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(s)
            ? "macOS"
            : /Linux/.test(s)
              ? "Linux"
              : "";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /OPR\/|Opera/.test(s)
      ? "Opera"
      : /Firefox\//.test(s)
        ? "Firefox"
        : /Chrome\//.test(s)
          ? "Chrome"
          : /Safari\//.test(s)
            ? "Safari"
            : "Browser";
  return os ? `${browser} on ${os}` : browser;
}

/** City / region / country from Vercel's edge geolocation headers (absent when running locally). */
export function placeFrom(headers: Headers | undefined) {
  const get = (k: string) => {
    const v = headers?.get(k);
    if (!v) return null;
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  return { city: get("x-vercel-ip-city"), region: get("x-vercel-ip-country-region"), country: get("x-vercel-ip-country") };
}

export function placeLabel(p: { city?: string | null; region?: string | null; country?: string | null }) {
  const country = p.country ? (countryName(p.country) ?? p.country) : null;
  return [p.city, country].filter(Boolean).join(", ") || "Unknown location";
}
function countryName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? null;
  } catch {
    return null;
  }
}

// ── Login events ──────────────────────────────────────────────────────────────────────

export type LoginEvent = {
  id: string;
  method: string;
  methodLabel: string;
  device: string;
  ip: string | null;
  place: string;
  created: string;
};

const toEvent = (r: Record<string, string | null>): LoginEvent => ({
  id: r.id!,
  method: r.method!,
  methodLabel: METHOD_LABEL[r.method!] ?? r.method!,
  device: r.device!,
  // Local development reports an all-zero address; hide it.
  ip: r.ip && !/^[0:.]+$/.test(r.ip) ? r.ip : null,
  place: placeLabel(r),
  created: r.created!,
});

/** Called for every new session. Never throws: a logging problem must not block a sign-in. */
export async function recordLogin(input: { userId: string; method: LoginMethod; userAgent?: string | null; ip?: string | null; headers?: Headers }) {
  try {
    const pool = getPool();
    const device = describeDevice(input.userAgent);
    const place = placeFrom(input.headers);
    // Is this device/place combination new for this user (last 90 days)?
    const seen = await pool.query(
      "SELECT 1 FROM public.login_events WHERE user_id=$1 AND device=$2 AND COALESCE(country,'')=COALESCE($3,'') AND created > now() - interval '90 days' LIMIT 1",
      [input.userId, device, place.country],
    );
    const first = await pool.query("SELECT 1 FROM public.login_events WHERE user_id=$1 LIMIT 1", [input.userId]);
    await pool.query(
      "INSERT INTO public.login_events(id,user_id,method,device,user_agent,ip,city,region,country) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [crypto.randomUUID(), input.userId, input.method, device, input.userAgent ?? null, input.ip ?? null, place.city, place.region, place.country],
    );
    if (!seen.rowCount && first.rowCount) {
      await notify([input.userId], {
        kind: "security",
        title: "New sign-in to your account",
        body: `${device} · ${placeLabel(place)} · ${METHOD_LABEL[input.method] ?? input.method}. If this wasn't you, tell an owner straight away.`,
        link: "/app/settings",
      });
    }
  } catch (e) {
    console.error("recordLogin failed:", (e as Error).message);
  }
}

export async function loginHistory(userId: string, limit = 15): Promise<LoginEvent[]> {
  const { rows } = await getPool().query("SELECT * FROM public.login_events WHERE user_id=$1 ORDER BY created DESC LIMIT $2", [userId, limit]);
  return rows.map(toEvent);
}

/** Latest sign-in per user, for the Users tab. */
export async function lastLogins(): Promise<Map<string, LoginEvent>> {
  const { rows } = await getPool().query("SELECT DISTINCT ON (user_id) * FROM public.login_events ORDER BY user_id, created DESC");
  return new Map(rows.map((r) => [r.user_id as string, toEvent(r)]));
}

// ── Notifications ─────────────────────────────────────────────────────────────────────

export type Notification = { id: string; kind: string; title: string; body: string; link: string | null; created: string; read: boolean };

export async function notify(userIds: string[], n: { kind: string; title: string; body?: string; link?: string | null }) {
  const ids = [...new Set(userIds.filter(Boolean))];
  for (const userId of ids) {
    await getPool().query("INSERT INTO notifications(id,user_id,kind,title,body,link) VALUES($1,$2,$3,$4,$5,$6)", [
      crypto.randomUUID(),
      userId,
      n.kind,
      n.title.slice(0, 200),
      (n.body ?? "").slice(0, 1000),
      n.link ?? null,
    ]);
  }
}

/** Same as notify() but never throws — for side effects of other actions. */
export const notifySafely = (userIds: string[], n: Parameters<typeof notify>[1]) =>
  notify(userIds, n).catch((e) => console.error("notify failed:", (e as Error).message));

export async function listNotifications(userId: string): Promise<{ items: Notification[]; unread: number }> {
  const pool = getPool();
  const [{ rows }, count] = await Promise.all([
    pool.query("SELECT * FROM notifications WHERE user_id=$1 ORDER BY created DESC LIMIT 50", [userId]),
    pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL", [userId]),
  ]);
  return {
    unread: count.rows[0]?.n ?? 0,
    items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, created: r.created, read: !!r.read_at })),
  };
}

export async function markRead(userId: string, ids?: unknown) {
  if (Array.isArray(ids) && ids.length) {
    await getPool().query("UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL AND id = ANY($2::text[])", [userId, ids.map(String).slice(0, 100)]);
  } else {
    await getPool().query("UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL", [userId]);
  }
}
