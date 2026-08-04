# BankSheet SEO

SEO auditing and search-visibility monitoring for `seo.banksheet.pro`, plus the
**BankSheet SEO Analyzer** Chrome extension.

Part of the BankSheet Pro product family, but a **completely separate
application** — its own repository, database, deployment and credentials. It
shares no database, session, `APP_KEY` or secret with BankSheet Pro.

## Single purpose

> Analyze the SEO quality and Google search visibility of a webpage the user
> intentionally chooses to inspect.

The extension does one thing. It never runs continuously, never reads other
tabs, never collects browsing history, and transmits nothing to the server
without an explicit, disclosed user action.

## Layout

```
SEO-BankSheet/
├── apps/
│   ├── web/          Laravel 13 SaaS + REST API (/api/v1)
│   └── extension/    Chrome Manifest V3 (React + TypeScript + Vite)
├── packages/shared/  TypeScript schemas shared across the boundary
├── deployment/       Nginx, Supervisor, cron, env templates
├── docs/             Architecture, setup, deployment, privacy, API
└── .github/workflows/
```

## Status

See **`HANDOVER.md`** for an accurate, per-slice status. Phase 1, Slice 1 (the
Laravel SaaS foundation, 151 tests) and Slice 2 (the Chrome extension, 92 audit
rules, 410 tests) are complete. Slices 3–10 are outstanding. Nothing in this
repository is presented as finished unless `HANDOVER.md` says it is.

## Quick start (backend)

```bash
cd apps/web
composer install          # requires Packagist access; see HANDOVER.md
cp .env.example .env
php artisan key:generate
npm ci && npm run build   # without this, 13 feature tests fail on the Vite manifest
php artisan migrate --seed
php artisan test
```

## Quick start (extension)

```bash
cd apps/extension
npm ci
npm run lint && npm run typecheck && npm run test
npm run build             # also runs the no-network privacy check
npm run package           # writes artifacts/banksheet-seo-analyzer-v<version>.zip
npm run verify:chrome     # loads the built extension in headless Chromium
```

Load it manually with `chrome://extensions` → Developer mode → **Load unpacked**
→ `apps/extension/dist`. Release and privacy details are in
`docs/CHROME_STORE_RELEASE.md` and `docs/PRIVACY_AND_PERMISSIONS.md`.

## Principles

- Business logic lives in services and policies, not controllers.
- Every tenant-scoped query passes through a `visibleTo()` scope **and** a policy.
- Plan limits are resolved only through `SeoEntitlementResolver`; plan names are
  never compared inline.
- Deterministic rules in version one — no AI dependency, no paid third-party
  SEO or backlink API.
- Secrets exist only in server environment variables, never in the extension.
