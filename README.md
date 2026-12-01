# Crossy Games ERP

| Folder | What it is |
|---|---|
| `apps/web` | Next.js web app + API (Neon Postgres, Better Auth, TanStack Query, Framer Motion) — see its README |
| `apps/desktop` | macOS desktop app (Tauri 2) that wraps the deployed web app — see its README |
| `Crossy ERP.zip` | The original app this was rebuilt from (reference only) |

Quick start:

```bash
cd apps/web && npm install && npm run db:setup && npm run dev   # http://localhost:3000
cd apps/desktop && npm install && npm run dev                   # Mac window on the same app
```
