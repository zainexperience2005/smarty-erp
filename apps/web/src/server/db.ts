import "server-only";
import { Pool as NeonPool, neonConfig, types as neonTypes } from "@neondatabase/serverless";
import pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Minimal pg-compatible pool interface. Production uses Neon's serverless Pool
 * (WebSocket); tests and local Postgres use node-postgres. Both speak the same API.
 */
export interface Queryable {
  query<R = Row>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}
interface PoolLike extends Queryable {
  connect(): Promise<Queryable & { release(err?: boolean | Error): void }>;
  end(): Promise<void>;
}
export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// int8 (sums, bigint money) and numeric come back as strings by default; amounts are
// bounded far below 2^53, so numbers are exact.
for (const t of [neonTypes, pg.types]) {
  t.setTypeParser(20, (v: string) => Number(v));
  t.setTypeParser(1700, (v: string) => Number(v));
  // timestamptz → ISO-8601 string (JSON-safe, sortable)
  t.setTypeParser(1184, (v: string) => new Date(v).toISOString());
}

const globalForDb = globalThis as unknown as { __crossyPool?: PoolLike };

function createPool(url: string): PoolLike {
  const isNeon = /\.neon\.tech/i.test(url) && process.env.DB_DRIVER !== "pg";
  if (isNeon) {
    if (typeof WebSocket !== "undefined") neonConfig.webSocketConstructor = WebSocket;
    return new NeonPool({ connectionString: url, max: 5 }) as unknown as PoolLike;
  }
  return new pg.Pool({ connectionString: url, max: 5 }) as unknown as PoolLike;
}

function rawPool(): PoolLike {
  if (!globalForDb.__crossyPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not configured");
    globalForDb.__crossyPool = createPool(url);
  }
  return globalForDb.__crossyPool;
}

// ── Companies (multi-tenant) ─────────────────────────────────────────────────────────
// Each company's books live in their own Postgres schema with the same tables. The schema of the
// current request is kept in AsyncLocalStorage and applied as the connection's search_path, so the
// engine, reports and agent keep using unqualified table names. Shared tables (sign-in, companies,
// roles) live in `public`, which is always on the path after the company schema.
// Note: needs session-level connections (local Postgres or Neon's direct, non-pooler host).

export type CompanyRole = "ceo" | "accountant" | "admin" | "member";
export type TenantStore = { schema?: string; companyId?: string; companyName?: string; userId?: string; role?: CompanyRole };
const tenantAls: AsyncLocalStorage<TenantStore> = ((globalThis as { __smartyTenant?: AsyncLocalStorage<TenantStore> }).__smartyTenant ??= new AsyncLocalStorage<TenantStore>());

/** The company of the current request or job, if one was chosen. */
export const tenantStore = (): TenantStore | undefined => tenantAls.getStore();
/** Runs `fn` with `store` as the company context (jobs, scripts, cross-company reads). */
export const runInCompany = <T>(store: TenantStore, fn: () => Promise<T>): Promise<T> => tenantAls.run(store, fn);
/**
 * Starts a (mutable) company context for the rest of the current request. Must be called
 * synchronously before the caller's first `await` so the caller's continuation inherits it.
 */
export function enterTenant(): TenantStore {
  const existing = tenantAls.getStore();
  if (existing) return existing;
  const store: TenantStore = {};
  tenantAls.enterWith(store);
  return store;
}

const SCHEMA_RE = /^[a-z][a-z0-9_]{0,40}$/;
export const isSchemaName = (s: string) => SCHEMA_RE.test(s);
const searchPath = () => {
  const s = tenantAls.getStore()?.schema;
  if (s && !SCHEMA_RE.test(s)) throw new Error("Invalid company schema");
  return s ? `"${s}", public` : "public";
};
const pathOfClient = new WeakMap<object, string>();
type Client = Queryable & { release(err?: boolean | Error): void };
async function prepare(client: Client) {
  const want = searchPath();
  if (pathOfClient.get(client) === want) return;
  await client.query(`SET search_path TO ${want}`);
  pathOfClient.set(client, want);
}

const tenantPool: PoolLike = {
  async query(text, params) {
    const client = await rawPool().connect();
    let broken: Error | undefined;
    try {
      await prepare(client);
      return await client.query(text, params);
    } catch (e) {
      // A dropped connection must not go back to the pool.
      if (!(e as { code?: string }).code) broken = e as Error;
      throw e;
    } finally {
      client.release(broken);
    }
  },
  async connect() {
    const client = await rawPool().connect();
    try {
      await prepare(client);
    } catch (e) {
      client.release(e as Error);
      throw e;
    }
    return client;
  },
  end: () => rawPool().end(),
} as PoolLike;

/** The pool, scoped to the current company's schema (or `public` outside a company context). */
export function getPool(): PoolLike {
  return tenantPool;
}

/** Replace the pool (used by integration tests). */
export function setPool(pool: PoolLike | undefined) {
  globalForDb.__crossyPool = pool;
}

export class SerializationRetryError extends Error {}

/**
 * Runs `fn` inside a SERIALIZABLE transaction. Every write in the ERP goes through here,
 * so concurrent requests can never interleave into an inconsistent ledger.
 * Serialization conflicts (40001 / 40P01) are retried automatically.
 */
export async function transaction<T>(fn: (tx: Queryable) => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await getPool().connect();
    let broken = false;
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        broken = true;
      }
      const code = (error as { code?: string }).code;
      if ((code === "40001" || code === "40P01") && attempt < attempts) {
        await new Promise((r) => setTimeout(r, 25 * attempt + Math.random() * 50));
        continue;
      }
      throw error;
    } finally {
      client.release(broken);
    }
  }
}
