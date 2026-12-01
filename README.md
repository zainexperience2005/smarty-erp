# Smarty ERP

Multi-company accounting and ERP (Next.js 16 + Neon Postgres), with a Windows/Mac desktop app and a Claude connector and plugin.

| Folder | What it is |
|---|---|
| `apps/web` | Web app and API, including the Claude connector at `/api/mcp` |
| `apps/desktop` | Desktop app (Tauri 2) that wraps the deployed web app; the Windows installer is built by GitHub Actions |
| `claude-plugin/smarty-erp` | Claude plugin: connector, `/setup-smarty-erp` and usage skills |
| `scripts/configure-url.mjs` | Points the desktop app and the plugin at a deployed URL |

**New machine or new deployment:** ask Claude to *"follow SETUP.md"*. It sets up the database, Google sign-in, Vercel, Inngest, the Windows app and the Claude plugin step by step.

Local development: `cd apps/web && npm ci && npm run dev` (needs `apps/web/.env`, see SETUP.md).
