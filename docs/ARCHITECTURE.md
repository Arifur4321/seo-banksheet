# BankSheet SEO — Architecture Report (Phase 1)

**Status:** pre-implementation. Written after a read-only inspection of
`C:\Arifur-work\BankSheet\docuflow`. No file in that project was modified.

---

## 1. Path verification

| Path | Result |
|---|---|
| `C:\Arifur-work\BankSheet\docuflow` | **Readable.** Inspected read-only. |
| `C:\Arifur-work\BankSheet\SEO-BankSheet` | **Writable.** Verified by probe. |
| `C:\Arifur-work\SEO-BankSheet` | **Not reachable.** `C:\Arifur-work` is not connected to this session — only the `BankSheet` folder is. A names-only listing is visible; no read of file contents and no write is possible. |

Your brief names both locations (Phase 1 says `…\BankSheet\SEO-BankSheet`, Phase 2
and the acceptance criteria say `…\Arifur-work\SEO-BankSheet`). Only the first is
reachable, so the project is being built there.

This still satisfies the separation requirement: the BankSheet **git repository**
is `…\BankSheet\docuflow`. `…\BankSheet\SEO-BankSheet` is a *sibling* of that
repository, not inside it — it will have its own `.git`, its own `composer.json`
and its own remote. `docuflow/.gitignore` is irrelevant to it and nothing in
`docuflow` references it.

See §9 for how to relocate it to `C:\Arifur-work\SEO-BankSheet` if you prefer.

---

## 2. BankSheet Pro — inspection findings

### Runtime and tooling

| Item | Value | Consequence for BankSheet SEO |
|---|---|---|
| PHP | `^8.3` (VPS runs 8.4.x) | Target `^8.3`, test on 8.4 |
| Laravel | `^13.8` | Same major — Laravel 13 skeleton, `bootstrap/app.php` style |
| Test runner | **PHPUnit `^12.5`** | Use PHPUnit, **not Pest** — see note below |
| Formatter | Laravel Pint `^1.27` | Same, same default ruleset |
| Frontend | Vite + Tailwind + Alpine, `pdfjs-dist` | Vite + Tailwind shared; React only in the extension |
| Billing | Cashier `^16.5` | Same major |
| Social auth | Socialite `^5.27` | Reusable pattern for Google OAuth |

> **Test-runner note.** `composer.json` lists `pestphp/pest-plugin` under
> `config.allow-plugins`, but Pest itself is **not** installed. Every test extends
> `Tests\TestCase` and uses `public function test_snake_case(): void` with
> `RefreshDatabase`. The convention is PHPUnit; the allow-plugins entry is
> vestigial. BankSheet SEO follows PHPUnit.

### Authentication

Breeze-derived, session-based, in `routes/auth.php`:
`register`, `login`, `logout`, `forgot-password`, `reset-password/{token}`,
`verify-email`, `verify-email/{id}/{hash}`, `email/verification-notification`,
`confirm-password`.

**Google login exists** — `Auth\GoogleAuthController` via
`Socialite::driver('google')`, with `google_id`, `google_avatar` and
`auth_provider` columns on `users`. Redirect URI is env-driven.

Email verification is wired but **not enforced** on the authenticated route
group (`routes/web.php` uses `middleware('auth')` only, no `verified`).

### Tenancy — this is the most important finding

```
Company  (1) ─── (n) User          users.company_id, users.role
Company  (1) ─── (n) EmployeeInvitation
Company  ── Billable (Cashier customer)
```

- **The `Company` is the tenant *and* the Stripe customer** —
  `Cashier::useCustomerModel(Company::class)` in `AppServiceProvider`. `User` is
  **not** billable. Subscriptions, usage counters and plan limits all live on
  `companies`.
- A user belongs to **exactly one** company (`users.company_id`, nullable).
  `InvitationService::acceptAsExistingUser()` explicitly refuses to move a user
  who already belongs to another company.
- Isolation is enforced by `scopeVisibleTo(Builder, User)` on ~14 models
  (`where('company_id', $user->company_id)` unless platform admin) plus 12
  policies registered with `Gate::policy(...)`.

**Implication for BankSheet SEO:** the brief asks for
*organizations / workspaces* with Owner/Admin/Member. BankSheet's `Company` is
exactly that concept under a different name. BankSheet SEO will use
`organizations` (the brief's vocabulary) with the **same one-tenant-per-user
invariant and the same `visibleTo` + policy pattern**, so a future SSO bridge
maps `Company ↔ Organization` 1:1 with no data reshaping.

### Roles

`users.role` string. Constants: `admin` (platform super-admin, outside the
company tiers), `owner`, `company_admin`, `member`. `reviewer`/`uploader`/
`viewer` are dead — folded into `member` by migration `2026_07_23_100000`.

Rules, enforced in `User` and in `TeamController` + `EmployeeInvitationPolicy`:
Owner may grant Admin or Member; Admin may grant Member only; Member may grant
nothing; the Owner is never removable or demotable.

**BankSheet SEO maps:** `owner` → Owner, `company_admin` → **Admin**,
`member` → Member. Same matrix, same policy shape.

### Plans and entitlements

`config/plans.php`, `default => free`:

| Plan | seats | docs | conversions | e-sign | pages | web scans | profiles | storage |
|---|---|---|---|---|---|---|---|---|
| free | 2 | 10 | 10 | 10 | 50 | 25 | 1 | 256 MB |
| starter | 10 | 200 | 200 | 100 | 1 500 | 1 000 | 10 | 2 GB |
| professional | 30 | 2 000 | 2 000 | 1 000 | 10 000 | 5 000 | 50 | 10 GB |
| enterprise | 200 | 10 000 | 10 000 | 10 000 | 50 000 | 20 000 | 200 | 50 GB |

Resolution chain (the pattern to mirror):

```
PlanCatalog::resolvePlanKeyForCompany()   Cashier subscribed('default')
        └─ stripe_price → plan key            → else companies.plan → else default
PlanCatalog::applyToCompany()             writes limits + features_json onto the company
PlanEnforcementService                    assertCanX() / reserveX() under lockForUpdate()
                                          + resetExpiredUsagePeriod() monthly rollover
```

Usage counters (`used_documents`, `used_esign_requests`, …) live as columns on
`companies`, reserved atomically inside `DB::transaction` + `lockForUpdate`.

**BankSheet SEO mirrors this exactly** as `SeoEntitlementResolver` (plan →
limits/features) and `SeoUsageService` (atomic reserve/refund/rollover), with
limits in `config/seo-plans.php` + a DB-backed `plan_entitlements` table so they
are tunable without code changes. Plan **names** are shared; **values are
independent** — SEO limits are projects/crawls/audits, not documents.

### Stripe

Cashier on `Company`, price IDs from `STRIPE_PRICE_{PLAN}` env vars, webhook at
`POST /stripe/webhook` (CSRF-exempt, signature-verified),
`StripeWebhookController` extends Cashier's. `DowngradeExpiredSubscriptions`
reconciles lapsed subscriptions nightly as a safety net for missed webhooks.

No key is copied. BankSheet SEO ships **placeholders only**.

### API layer and SSO — decisive finding

```php
// docuflow/bootstrap/app.php
->withRouting(
    web:      __DIR__.'/../routes/web.php',
    commands: __DIR__.'/../routes/console.php',
    health:   '/up',
)
```

There is **no `api:` entry, no `routes/api.php`, no Sanctum, no Passport**, and
no OAuth-provider or signed-SSO mechanism anywhere in the codebase. The only
machine-to-machine surfaces are the Stripe and Dropbox-Sign inbound webhooks.

**Verdict, per your instruction #4:** no safe mechanism exists to integrate
through, so BankSheet SEO ships **standalone authentication** in v1. No shared
database, no shared `APP_KEY`, no shared session cookie, no password sharing.
`docs/BANKSHEET_SSO_INTEGRATION.md` will specify the minimal, additive changes
BankSheet would later need (one-time authorization code + server-to-server
entitlement lookup) — as a document only. **The BankSheet repository is not
modified.**

### Queue, scheduler, mail

- Queue default `database` (`QUEUE_CONNECTION`), `retry_after` 660,
  `after_commit => false`; Redis is configured but not the default — matching
  your "Redis through configuration, database fallback" requirement exactly.
- Scheduler in `routes/console.php`: five commands, all `withoutOverlapping()`,
  cron enabled manually on the VPS.
- Mail env-driven; transactional mailables implement `ShouldQueue` and are
  dispatched with `Mail::to()->queue()`.

### Localization and design system

13 locales (`en, it, de, es, fr, nl, pl, pt, sv, bn, ja, ko, zh`), each with a
directory **and** a flat `{locale}.json`. `SetLocale` middleware appended to the
`web` group; `POST /locale` switches it.

Visual identity: Tailwind, **emerald-600 primary**, stone neutrals, `rounded-3xl`
cards with `shadow-sm ring-1 ring-stone-200`, `rounded-full` buttons, a shared
`x-app-layout` with collapsible sidebar, and `x-status-badge` for states.
BankSheet SEO reuses the **tokens and component grammar** so the products feel
related, with its own accent for identity separation.

### SEO implementation (directly reusable pattern)

`config/seo.php` (42 KB) is a declarative page catalogue —
`features`, `use_cases`, `public`, plus `sitemap.lastmod` overrides. Routes render
a shared `seo.page` Blade view. `/sitemap.xml` and `/robots.txt` are generated in
`routes/web.php` from that config, with private routes explicitly `Disallow`ed
and excluded from the sitemap.

BankSheet SEO adopts the same config-driven approach for its public pages.

### Deployment

No CI/CD in the repo (`.github/` absent) — GitHub Actions will be **new**.
`docs/` already contains `google-search-console-setup.md`, worth reading before
writing the SEO equivalent. Deploy target `/var/www/docuflow`, Nginx + PHP 8.4-FPM
+ `docuflow-worker` Supervisor unit + cron scheduler.

---

## 3. What is reused vs. kept separate

**Reused (conventions, not code):** Laravel 13 skeleton shape; PHPUnit +
`RefreshDatabase`; Pint defaults; `visibleTo` scope + policy isolation; the
`PlanCatalog`/`PlanEnforcementService` entitlement pattern; queued-mailable
discipline; `withoutOverlapping()` scheduling; config-driven SEO pages; the
Tailwind design tokens; the 13-locale layout.

**Deliberately not carried over:** any `.env` value or credential; the database;
PDF/e-sign/barcode/OCR/bank-statement logic; `config/seo.php` content; generated
files, `vendor/`, `node_modules/`, `public/build`.

**Deliberately different:** React + TypeScript in the extension (BankSheet uses
Alpine); a real versioned REST API under `/api/v1` (BankSheet has none); OAuth
2.0 + PKCE authorization server for the extension; `organizations` naming.

---

## 4. Target architecture

```
SEO-BankSheet/
├── apps/
│   ├── web/          Laravel 13 SaaS + /api/v1  (seo.banksheet.pro)
│   └── extension/    Chrome MV3, React+TS+Vite, side panel
├── packages/shared/  TS schemas shared by extension and API contract
├── docs/             13 documents + OpenAPI
├── deployment/       Nginx, Supervisor, cron, .env.example
└── .github/workflows/
```

**Trust boundary.** The extension holds no secret. It analyses the active tab
locally and transmits nothing until the user explicitly invokes a server feature.
Stripe, Google tokens and the future OpenAI key exist **only** server-side. The
backend is the sole authority on plan access and usage.

**Extension auth.** OAuth 2.0 Authorization Code + PKCE (S256) against the SEO
backend as a first-party public client — no client secret in the extension.
Short-lived access tokens, rotating and revocable refresh tokens.

**Crawler.** Queue jobs with per-domain rate limits, bounded page/depth/size/time
budgets, robots.txt compliance, sitemap discovery, canonical dedup, redirect-loop
detection, cancellation, and SSRF defence that resolves and validates DNS before
each request *and re-validates after every redirect* (DNS-rebinding defence).

**Recommendations.** `SeoRecommendationProvider` interface;
`RuleBasedSeoRecommendationProvider` is the v1 implementation and is fully
deterministic. An OpenAI provider is scaffolded behind `SEO_AI_ENABLED=false` and
never surfaces a broken button.

---

## 5. Decisions taken without asking

Recorded so you can veto any of them:

1. **Build location** — `C:\Arifur-work\BankSheet\SEO-BankSheet` (the only
   writable path you named). Relocation instructions in §9.
2. **PHPUnit, not Pest** — matches the actual BankSheet convention.
3. **Standalone auth for v1** — forced by the absence of any API/SSO surface in
   BankSheet. This is your own instruction #4, not an invention.
4. **`organizations` as the tenant table**, 1:1-mappable to BankSheet's
   `companies`, so a later SSO bridge needs no data migration.
5. **Plan *names* shared, plan *values* independent** — SEO limits are
   projects/crawls/audits; reusing document quotas would be meaningless.

Anything that would materially change security, billing or data architecture
beyond these is flagged rather than guessed.

---

## 6. Build order

| # | Slice | Gate |
|---|---|---|
| 1 | Laravel skeleton, config, `.env.example`, CI, Pint, PHPUnit harness | `php artisan test` green on a trivial suite |
| 2 | Auth, organizations, roles, invitations, tenant isolation | isolation + role-matrix tests |
| 3 | Entitlements + usage (`SeoEntitlementResolver`, `SeoUsageService`) | plan-limit tests |
| 4 | Audit domain + `/api/v1` audit upload + OAuth/PKCE | PKCE, token refresh/revoke, idempotency tests |
| 5 | **Extension MV3**: extraction, scoring, side panel, export | Vitest + production build + unpacked smoke test |
| 6 | Crawler + SSRF + robots/sitemap | SSRF, redirect-revalidation, robots tests |
| 7 | Search Console (disabled without credentials) | token-encryption + graceful-absence tests |
| 8 | Backlinks: import, monitor, history, alerts | monitoring job tests |
| 9 | Public SEO pages, sitemap, robots, noindex on private | metadata tests |
| 10 | Docs, OpenAPI, Chrome Store pack, deployment | checklist review |

Slices 1–5 make the product demonstrable end-to-end: register, create a project,
audit a page in the browser, save it. 6–10 complete the brief.

---

## 7. Scope and honesty

This brief is a multi-week engineering programme — a production SaaS, an OAuth
authorization server, a safe distributed crawler, a Search Console integration, a
backlink monitor, a polished MV3 extension, ~13 documents, an OpenAPI spec, CI/CD
and two test suites.

I will not claim more than is actually built and verified. Every report will
state exactly which commands ran and what they returned, and anything blocked by
this environment will be named with the command you need to run instead. No
placeholder will be presented as working functionality.

---

## 8. Known environment constraints

| Constraint | Effect |
|---|---|
| `C:\Arifur-work` not connected | Build path is `…\BankSheet\SEO-BankSheet`; §9 relocates it |
| Device bridge cannot delete files | Files can be created and overwritten, never removed. Anything to discard is moved to a `_to_delete\` folder for you |
| `ext-bcmath` absent in this sandbox | Composer installs with `--ignore-platform-req=ext-bcmath`; **required on the VPS** for Cashier |
| Chrome/Chromium | Chromium + Playwright are available here, so the unpacked-extension smoke test can genuinely run |
| No network to arbitrary hosts | Crawler/SSRF tests use local fixtures and mocked transports, never live sites |

---

## 9. Relocating to `C:\Arifur-work\SEO-BankSheet`

Nothing references the parent directory, so a move is safe at any point — before
or after `git init`. In PowerShell:

```powershell
Move-Item C:\Arifur-work\BankSheet\SEO-BankSheet C:\Arifur-work\SEO-BankSheet
```

To let me keep working there afterwards, click **Add folder** in the Claude
desktop app and select `C:\Arifur-work\SEO-BankSheet` (or create that folder now
and I will build straight into it).
