# Crossy Games ERP — Mac desktop app

A native macOS app (Tauri 2) that opens the hosted Crossy ERP web app in its own window with the Crossy icon,
Dock entry and standard Mac menus (copy/paste, full screen, ⌘Q). All data and logic live in the web app + Neon,
so the desktop and web versions are always identical.

## One-time setup (Mac)

```bash
xcode-select --install                                   # Apple command-line tools
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust
cd apps/desktop && npm install
```

## Run / build

```bash
# Dev: points at your local web app (run `npm run dev` in apps/web first)
npm run dev

# Dev window on the live site
npm run dev:live

# Release build — opens https://crossy-games-erp.vercel.app
npm run build
# Apple Silicon installer for the ERP sidebar download
npm run build:arm64
# → src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/Crossy ERP_*_aarch64.dmg

# One app for Intel + Apple Silicon (needs both Rust targets)
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run build:universal
```

The app opens https://crossy-games-erp.vercel.app by default. To use another domain, build with
`CROSSY_ERP_URL=https://other-domain npm run build`; setting `CROSSY_ERP_URL` when launching overrides it.
Add the deployed URL to `TRUSTED_ORIGINS` only if you serve the app from more than one domain.

For a desktop release, copy the Apple Silicon DMG to
`apps/web/public/downloads/Crossy-ERP-macOS-arm64.dmg` for the sidebar download and upload the same file to the GitHub release.

Unsigned builds: the first launch needs right-click → **Open**. For distribution, sign and notarize with an Apple
Developer ID (`APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` env vars — see Tauri docs).
