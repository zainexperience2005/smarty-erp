# Handoff (2 Dec 2026)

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
| Accounting | Rules, Recurring, Journal entries, Account history, Reclassify | Kit styling only. Compare with `accounting_*` designs; e.g. coloured type pills on Recurring, the auto-add switch column on Rules |
| Expenses & Bills | Supplier detail (header card, open bills), Purchase cycle (step cards) | Done |
| Expenses & Bills | Expense transactions, Suppliers, Bills, Bill payments, Quotations, Mileage | Kit styling only (`expenses_*` designs) |
| Sales | Sales cycle cards, Invoices | Done |
| Sales | Overview, Sales transactions, Orders, Deliveries, Payments, Credit notes, Products & services | Kit styling only (`sales_*`). The Overview could get the 2-bar invoiced vs collected chart and the top-customers card from `sales_overview` |
| Customer Hub | Overview (funnel cards, deals to watch), Opportunities (kanban), Customer detail | Done |
| Customer Hub | Customers, Leads, Estimates, Proposals, Contracts, Appointments | Kit styling only (`customer_hub_*`; Appointments could become an agenda grouped by day) |
| Inventory / Team | Inventory, Purchase orders, Item receipts, Employees, Time activities | Kit styling only (`inventory_*`, `team_*`; timesheet grid in `team_time_activities`) |
| Projects | Project profit cards | Done |
| Reports | Catalog (section cards, favourite tiles), Report sheet | Done |
| Reports | Custom, Management pack, KPIs, Dashboards, Cash flow, Budgets | Kit styling only (`reports_*`) |
| Agent | Chat bubbles and approval card | Done |
| Agent | Runs & usage, Incidents, Agent settings | Kit styling only (`ai_agent_*`) |
| Settings | Panels, tabs, Company in two columns | Done; compare `settings_*` |

## Open items
1. Finish the "kit styling only" rows above, one app per commit. Check each at 1440 px and 390 px.
2. Confirm the Mac build workflow publishes `Smarty-ERP-macOS-AppleSilicon.dmg` (its first run built the DMG but failed to push; the publish step has since been fixed).
3. Inngest: open the Inngest dashboard and confirm the app synced with its functions (recurring transactions, agent jobs). `/api/inngest` should answer once the deploy carries the new keys.
4. Google sign-in screen is still in **Testing** (only the CEO is a test user). Publishing it needs the owner in Google Cloud › Google Auth Platform › Audience.
5. `npm test` needs a disposable Postgres. Never run it against the production Neon branch.

## Working rules
- Build: `cd apps/web && npm ci && npx tsc --noEmit && npx eslint src && npm run build`.
- Never commit `.env*`. Production env vars live on Vercel.
- Commit messages end with the Co-Authored-By line used in the history. Push to `main` to deploy.
