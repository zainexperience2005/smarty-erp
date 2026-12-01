# Smarty ERP setup (for Claude)

This file sets up the whole project on a new computer, from a copy of this repository to a deployed app with its Windows installer and Claude plugin.
When someone asks you to "follow SETUP.md", work through the steps **in order**. Confirm each step worked before you start the next, and report progress in one short line per step.

## Rules while you work
- **Ask the user only for what you can't create or decide yourself.** Collect it in one message at the start (step 1).
- **Never** paste secrets into chat, commit `.env*` files, or print secret values. Generate secrets with the commands below.
- Sign-ins, accepting terms, adding payment details and publishing to the public: leave these to the user. Give them the exact link or click path, then continue once they say it's done.
- Steps marked **(user)** need the user in a browser. Everything else you can run with the CLI.
- Everything here runs on free tiers. Stop and ask before anything that would cost money.
- On Windows, use PowerShell or Git Bash. The commands are written for bash; adapt the env-var syntax for PowerShell.

## What gets built
| Part | Where | Result |
|---|---|---|
| Web app + API | `apps/web` (Next.js 16) | Deployed on Vercel, e.g. `https://<name>.vercel.app` |
| Database | Neon Postgres | One schema per company, auth tables in `public` |
| Claude connector | `apps/web/src/app/api/mcp` | `https://<name>.vercel.app/api/mcp` (OAuth through the ERP sign-in) |
| Claude plugin | `claude-plugin/smarty-erp` | Zip served at `/downloads/Smarty-ERP-Claude-plugin.zip` |
| ChatGPT connector kit | `chatgpt-plugin/smarty-erp` | Zip served at `/downloads/Smarty-ERP-ChatGPT-connector.zip` (setup steps + project instructions) |
| Windows app | `apps/desktop` (Tauri 2) | Built by GitHub Actions, served at `/downloads/Smarty-ERP-Windows-Setup.exe` |
| Background jobs | Inngest (`/api/inngest`) | Recurring transactions, AI briefings, budget checks |

---

## 1. Ask the user (one message)
1. **CEO email.** Must be a Google account; the first sign-in with it becomes the CEO.
2. **CEO name.**
3. **App name for the URL**, e.g. `smarty-erp-acme`, which gives `https://smarty-erp-acme.vercel.app`. Check that the address is free: `curl -s https://<name>.vercel.app` must return `DEPLOYMENT_NOT_FOUND`.
4. **GitHub account** the repo goes to, and confirmation that they're signed in to github.com, vercel.com, console.neon.tech and console.cloud.google.com in their browser.
5. **Optional:** an SMTP sender for emails (e.g. a Gmail address plus an app password), and an OpenAI API key for the AI agent. Both can be added later.
6. **Mock data:** load the 4 demo companies, or start empty?

## 2. Tools
Check these, and install any that are missing (ask before installing system software):
- Node.js 22 or newer (`node -v`) and npm
- git
- Vercel CLI: `npx vercel@latest --version`. If it says logged out, run `npx vercel@latest login`; the user approves the device code in the browser **(user)**.
- Rust is **not** needed: GitHub Actions builds the Windows app. To build the Mac app, the user needs a Mac (see step 12).

Then run `cd apps/web && npm ci`.

## 3. Database (Neon)
1. Create a Neon project named after the app (free tier, Postgres 18, region closest to the users). Use the Neon MCP server if you have it, `npx neonctl projects create`, or ask the user to click **New project** at https://console.neon.tech **(user)**.
2. Get the connection string for the `neondb` database, then **remove `-pooler` from the host** so it uses a direct connection. The app sets `search_path` per connection, which needs session-level connections. Keep `?sslmode=require`.

## 4. Secrets
Generate three 32-byte secrets:
```bash
node -e "for (const n of ['BETTER_AUTH_SECRET','AGENT_KEYS_ENCRYPTION_KEY','TOOL_APPROVAL_SECRET']) console.log(n+'='+require('crypto').randomBytes(32).toString('base64'))"
```

## 5. `apps/web/.env`
Copy `apps/web/.env.example` to `apps/web/.env` and fill in:
| Key | Value |
|---|---|
| `DATABASE_URL` | the direct Neon URL from step 3 |
| `BETTER_AUTH_SECRET`, `AGENT_KEYS_ENCRYPTION_KEY`, `TOOL_APPROVAL_SECRET` | from step 4 |
| `BETTER_AUTH_URL` | `https://<name>.vercel.app` |
| `OWNER_EMAIL`, `OWNER_NAME` | the CEO from step 1 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | from step 7 (fill in later) |
| `SMTP_HOST` (`smtp.gmail.com`), `SMTP_PORT` (`465`), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | optional (step 1) |
| `OPENAI_API_KEY` | optional (step 1) |
| `STORAGE_*` | optional: S3-compatible storage for receipts (e.g. Neon object storage). Leave empty to skip attachments. |
| `INNGEST_*` | leave empty: the Vercel integration sets them (step 11) |

`.env` is git-ignored. Check that `git status` never lists it.

## 6. GitHub repository
1. If the folder isn't a git repo yet: `git init -b main`, then `git add -A`, then commit.
2. Create a **private** repository (e.g. `smarty-erp`) under the user's account: use `gh repo create <name> --private --source . --push` if `gh` is installed and signed in; otherwise ask the user to create it at https://github.com/new **(user)** and push with `git remote add origin … && git push -u origin main`.
3. The workflow `.github/workflows/desktop-windows.yml` comes with the repo. On each push that changes `apps/desktop`, it builds the Windows installer and commits it to `apps/web/public/downloads/`. In the repo settings, check that **Settings › Actions › General › Workflow permissions** is set to **Read and write** **(user)**.

## 7. Google sign-in (Google Cloud) **(user)**
In https://console.cloud.google.com, in any project:
1. **Google Auth Platform › Branding**: app name "Smarty ERP", support email = the CEO email.
2. **Audience**: user type **External**. While it's in Testing, add the CEO email as a **test user**. To let anyone the CEO adds sign in, click **Publish app** later (basic sign-in scopes need no Google review).
3. **Clients › Create client › Web application**, named "Smarty ERP". Authorised redirect URIs:
   - `https://<name>.vercel.app/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google`
4. Copy the client ID and secret into `apps/web/.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).

## 8. Create the database tables and the CEO
```bash
cd apps/web
npm run db:setup                     # migrations, auth tables, CEO account and role
# optional demo data (step 1): 4 mock companies, about 15 minutes over the internet
SEED_DATABASE_URL="$DATABASE_URL" SEED_ALLOW_REMOTE=1 npm run db:seed
```
(`db:seed` re-runs `db:setup` itself. Add `-- --fresh` only to wipe a database you're sure is disposable.)

## 9. Point the desktop app and plugin at the URL
```bash
node scripts/configure-url.mjs https://<name>.vercel.app
git add -A && git commit -m "Configure deployment URL" && git push
```
This updates `apps/desktop` (the URL the app opens) `claude-plugin/smarty-erp` (connector URL and skills) and `chatgpt-plugin/smarty-erp`, and rebuilds both download zips in `apps/web/public/downloads/`. The push also starts the Windows build (step 6.3).

## 10. Vercel
1. Import the GitHub repo **(user, or CLI)**: https://vercel.com/new. Set the project name to `<name>`, **Root Directory** to `apps/web` and the framework to Next.js. Don't deploy before the env vars are set. If it deploys anyway, redeploy after step 10.3.
2. Link the folder: `cd apps/web && npx vercel@latest link --yes --project <name>`.
3. Add every non-empty key from `apps/web/.env` to **Production**, without printing values:
   ```bash
   cd apps/web
   for k in DATABASE_URL BETTER_AUTH_SECRET BETTER_AUTH_URL GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET OWNER_EMAIL OWNER_NAME \
            SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS MAIL_FROM AGENT_KEYS_ENCRYPTION_KEY TOOL_APPROVAL_SECRET OPENAI_API_KEY \
            STORAGE_ENDPOINT STORAGE_ACCESS_KEY_ID STORAGE_SECRET_ACCESS_KEY STORAGE_REGION STORAGE_BUCKET; do
     v=$(grep "^$k=" .env | head -1 | sed -E "s/^$k=\"?([^\"]*)\"?\s*$/\1/")
     [ -n "$v" ] && { npx vercel@latest env rm $k production --yes >/dev/null 2>&1; printf '%s' "$v" | npx vercel@latest env add $k production >/dev/null && echo "set $k"; }
   done
   ```
   Check with `npx vercel@latest env ls`.
4. If Vercel gave the project a different address, claim the chosen one with `npx vercel@latest domains add <name>.vercel.app <name>`.
5. Deploy by pushing to `main`; the GitHub integration builds it. You can also run `npx vercel@latest deploy --prod` from the repo root.

## 11. Inngest (background jobs)
Run `npx vercel@latest integration add inngest`. The first time, it prints a link where the user accepts Inngest's terms **(user)**. Then run the command again. It adds `INNGEST_SIGNING_KEY` and `INNGEST_EVENT_KEY` to the project. Redeploy, then confirm the app appears in the Inngest dashboard with its functions (recurring transactions, agent jobs).

## 12. Desktop apps
- **Windows:** after the push in step 9, wait for **Actions › Desktop app (Windows)** to finish (about 6 minutes). It commits `Smarty-ERP-Windows-Setup.exe` to `apps/web/public/downloads/`, and that push redeploys the site. To rebuild on demand, use **Run workflow** on that workflow.
- **Mac (Apple Silicon):** **Actions › Desktop app (Mac, Apple Silicon)** builds the DMG on a GitHub Mac runner and commits `Smarty-ERP-macOS-AppleSilicon.dmg` to `apps/web/public/downloads/`, served from the Downloads button. The app is not notarised, so on first open the user right-clicks the app and chooses **Open**.

## 13. Check everything
Run these against `https://<name>.vercel.app`:
- `/login` returns 200 and shows "Sign in to Smarty ERP".
- `/.well-known/oauth-authorization-server` returns JSON.
- `POST /api/mcp` without a token returns **401** with a `WWW-Authenticate` header.
- The user signs in with the CEO email **(user)** and sees the company switcher (or an empty "All companies" page with **Add company** if no demo data was loaded).
- The **Downloads** button (bottom of the left rail) offers **Windows app** and **Claude plugin**, and both files download.
- **Claude connector (user):** in Claude, go to **Settings › Connectors › Add custom connector**, paste `https://<name>.vercel.app/api/mcp`, then sign in and click **Allow**. You can also install the plugin zip and run `/setup-smarty-erp`, which also prepares the **Smarty ERP System** folder in Google Drive through Claude's own Google Drive connector.

## 14. Hand-over notes for the user
- Add people in **Settings › Manage users** (CEO, Chartered Accountant, Admin or Member per company). Anyone else who tries to sign in sees "contact your admin", and the CEO gets an email.
- Control what Claude may do in **Settings › Connector**, and review its activity in **Settings › Connector log**.
- Every push to `main` redeploys. Never commit `.env*`.
- To change the URL later, run step 9 with the new URL, update `BETTER_AUTH_URL` on Vercel, and add the new redirect URI to the Google client.
