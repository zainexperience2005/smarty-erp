# Handoff (2 Dec 2026, updated by the cloud session)

Where the work stands, for a cloud session that continues from GitHub. Production: https://smarty-erp-zain.vercel.app (Vercel project `smarty-erp`, deploys on every push to `main`). Database: Neon project "smarty ERP" (direct, non-pooler URL in Vercel env). See `CLAUDE.md` §6 for history and `SETUP.md` for a fresh install.

## Done
- **Multi-company Smarty ERP**: schema per company, roles CEO / Chartered Accountant / Admin / Member, company switcher, `/app/companies` group dashboard, 4 mock companies.
- **Sign-in**: only added emails; others see "contact your admin", recorded and emailed to the CEO. Sign-in activity reads `public.login_events`.
- **Users app** (`/app/users`, `users/add`, `users/roles`, `users/requests`, `users/activity`, plus the CEO's Connector access and Connector audit log). User management removed from Settings.
- **Connector** `/api/mcp` with its own OAuth (DCR, PKCE, refresh, RFC 9207 `iss`). Write tools validate required params. CEO connector permissions and log (`src/server/mcp/policy.ts`, `screens/connector.tsx`).
- **Downloads** (rail button, `shell/downloads-menu.tsx`): Windows installer and Mac Apple Silicon DMG (built by `.github/workflows/desktop-*.yml`, committed to `apps/web/public/downloads/`), Claude plugin zip (`claude-plugin/`), ChatGPT connector kit (`chatgpt-plugin/`). `scripts/configure-url.mjs <url>` rewrites URLs and rebuilds both zips.
- **Inngest**: Vercel integration installed (INNGEST_SIGNING_KEY / INNGEST_EVENT_KEY on Production).
- **Stitch redesign**: design system in `apps/web/src/app/globals.css` (slate/indigo/teal, Inter + JetBrains Mono, `shadow-card`), shell (rail, sidebar, top bar, company switcher), page kit (cards, tables, status pills with dots, money tiles, filter bar). Designs for every screen are in `design-guide/` (open each `code.html`; design system in `design-guide/stitch_smarty_erp_accounting_dashboard/smarty_erp_design_system.md`).

## Screens matched to the Stitch designs
| App | Screen | State |
|---|---|---|
| Group | All companies, Home, Sign-in, Invoices list | Done |
| Accounting | Bank transactions (account cards), Chart of accounts (type pills), Reconcile (summary cards), Receipts (card grid) | Done |
| Accounting | Rules (switch, category pills), Recurring (type pills), Journal (indigo numbers) | Done |
| Accounting | Account history, Reclassify | Kit styling only (`accounting_*`) |
| Expenses & Bills | Supplier detail (header card, open bills), Purchase cycle (step cards) | Done |
| Expenses & Bills | Expense transactions, Bills, Bill payments, Quotations (shared list: dates, due dates, pay buttons, pinned Action), Suppliers (status pills) | Done |
| Expenses & Bills | Mileage | Kit styling only (`expenses_mileage`) |
| Sales | Sales cycle cards, Invoices | Done |
| Sales | Overview (invoiced vs collected, collection rate) | Done |
| Sales | Sales transactions, Orders, Deliveries, Payments, Credit notes (shared list) | Done |
| Sales | Products & services | Kit styling only (`sales_products_services`) |
| Customer Hub | Overview (funnel cards, deals to watch), Opportunities (kanban), Customer detail | Done |
| Customer Hub | Appointments (agenda by day) | Done |
| Customer Hub | Customers (status pills, Receive payment buttons), Estimates (shared list) | Done |
| Customer Hub | Leads, Proposals, Contracts | Kit styling only (`customer_hub_*`) |
| Inventory / Team | Inventory (stock tiles, status pills), Employees (avatars), Timesheet (hour chips) | Done |
| Inventory | Purchase orders, Item receipts (shared list) | Done |
| Projects | Project profit cards | Done |
| Reports | Catalog (section cards, favourite tiles), Report sheet | Done |
| Reports | KPIs (compact cards, coloured change, sparklines), Budgets vs actual (summary cards, month groups, utilisation bars), Cash flow (shortfall banner, inflow/outflow chart, week grid), Dashboards (ranked share bars) | Done |
| Reports | Custom reports, Management pack | Kit styling only (`reports_*`) |
| Agent | Chat bubbles and approval card | Done |
| Agent | Runs & usage (spend vs budget, spend chart, status pills) | Done |
| Agent | Incidents, Agent settings | Kit styling only (`ai_agent_*`) |
| Settings | Panels, tabs, Company in two columns | Done; compare `settings_*` |

## Checking screens without the live site
The live site needs Google sign-in, so cloud sessions check screens on a local copy:
- Postgres 16 is installed in the container: `initdb` as a non-root user, start it on port 5433, `createdb crossy_dev`.
- `apps/web/.env.local` (git-ignored) with `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=http://localhost:3100`, `OWNER_EMAIL`, placeholder Google values; then `SEED_DATABASE_URL=… npm run db:seed`.
- Sign in by inserting a `session` row and a signed `crossy-erp.session_token` cookie, as `e2e/global-setup.ts` does, then screenshot with Playwright.
- The Stitch designs load Tailwind from a CDN the container cannot reach. Compile each `code.html` locally with `tailwindcss@3` using its inline `tailwind.config` (it exports via `module.exports`) to see them.

## Open items
1. Finish the "kit styling only" rows above, one app per commit. Check each at 1440 px and 390 px.
2. Confirm the Mac build workflow publishes `Smarty-ERP-macOS-AppleSilicon.dmg` (its first run built the DMG but failed to push; the publish step has since been fixed).
3. Inngest: integration installed; `/api/inngest` answers 401 to unsigned calls (expected). Confirm in the Inngest dashboard that the app synced with its functions.
4. Google sign-in screen is still in **Testing** (only the CEO is a test user). Publishing it needs the owner in Google Cloud › Google Auth Platform › Audience.
5. `npm test` needs a disposable Postgres. Never run it against the production Neon branch.

## Working rules
- Build: `cd apps/web && npm ci && npx tsc --noEmit && npx eslint src && npm run build`.
- Never commit `.env*`. Production env vars live on Vercel.
- Commit messages end with the Co-Authored-By line used in the history. Push to `main` to deploy.
