# Crossy Games ERP — web app

Next.js 16 (App Router) · React 19 · TypeScript · Neon Postgres · Drizzle · Better Auth · TanStack Query · Framer Motion.

A rebuild of the original Crossy ERP (single-file Cloudflare-worker app) with the **same screens and accounting rules**:
purchases (quotation → PO → GRN → invoice → payment), sales (quotation → order → delivery → invoice → receipt / credit),
expenses, journal vouchers, bank CSV import / categorize / match, budgets, reports (trial balance, GL, P&L, balance sheet,
aging, party statements, cash movement), period locks, reversals, recoverable deletes, demo data and test resets.

## Run it

```bash
npm install
cp .env.example .env        # fill in DATABASE_URL, BETTER_AUTH_SECRET, GOOGLE_*, OWNER_* (skip if .env exists)
npm run db:setup            # tables, auth tables, owner account — safe to re-run
npm run dev                 # http://localhost:3000
```

**Sign-in is Google only**, restricted to `@gamivision.com` Workspace accounts — there are no passwords. The owner
(`OWNER_EMAIL`) signs in first, then adds team members in **Settings → Users**; anyone not listed is refused.
Google OAuth client: consent screen *Internal*, redirect URI `<BETTER_AUTH_URL>/api/auth/callback/google` per environment.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run db:setup` | Applies `drizzle/` migrations, Better Auth tables, creates owner, claims the ERP |
| `npm run db:reset` | **Wipes the whole database** (asks you to type the host; `-- --yes` skips), then runs `db:setup` |
| `npm run db:generate` | New migration after editing `src/db/schema.ts` |
| `npm test` | Unit + integration tests (needs a throwaway Postgres in `TEST_DATABASE_URL`) |
| `npm run typecheck` / `lint` | Static checks |

## How it is built

- `src/server/erp/engine.ts` — every accounting rule, ported 1:1 from the original worker. Each request runs in one
  **SERIALIZABLE** Postgres transaction (auto-retried on conflicts), so the ledger can never be half-written.
- `drizzle/*_erp_controls` — database triggers as a second line of defence: allocations ≤ invoice, bills ≤ PO,
  postings must balance, ledger lines immutable (reverse instead), audit trail append-only.
- `src/app/api/erp/route.ts` — `GET ?r=<dataset>` and `POST {action…}`; session checked on every call.
- `src/proxy.ts` — redirects signed-out visitors to `/login`.
- `src/erp/` — the client app: `shell.tsx` (layout, splash, skeletons), `pages/`, `forms/`, `lib/api.ts` (TanStack Query).
  Each screen fetches only the datasets it needs, cached and prefetched on hover.
- Money is integer paisa/cents; FX rates are 6-decimal strings converted with BigInt (no floating point).

## Deploy (Vercel)

1. Import the repo, root directory `apps/web`.
2. Add env vars: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=https://<your-domain>`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OWNER_EMAIL`.
3. Run `npm run db:setup` once locally against the same `DATABASE_URL`.
