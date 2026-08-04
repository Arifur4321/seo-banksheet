# BankSheet SEO — Handover / Resume Checkpoint

**Local path:** `C:\Arifur-work\BankSheet\SEO-BankSheet`
**VPS path (future):** `/var/www/seo-banksheet`
**Domain (future):** `https://seo.banksheet.pro`
**Not committed, not pushed, not deployed.** `docuflow` untouched.

---

## Where the work stands

| Slice | State |
|---|---|
| Phase 1 — inspection + architecture report | **Complete** (`docs/ARCHITECTURE.md`) |
| Slice 1 — SaaS foundation | **Complete — 151 tests passing** |
| Slice 2 — Chrome extension | **Complete — built, tested, packaged, loaded in Chromium** |
| Slice 3 — OAuth/PKCE + saved audits | **Complete — end to end, both sides tested** |
| Slices 4–10 | Not started |

---

## Slice 2 — complete. Verified by execution.

Every number below came from a command that ran in this session. Nothing is
estimated.

```
npm ci                    →  268 packages
npm run lint              →  clean, 0 warnings (eslint, --max-warnings 0)
npm run typecheck         →  clean (tsc --noEmit, strict)
npm run test              →  410 tests, 410 passed, 12 files   (with dist/ present)
                             390 passed + 20 skipped on a clean checkout
npm run build             →  ok; privacy check passed over the built bundle
npm run package           →  artifacts/banksheet-seo-analyzer-v0.1.0.zip
                             13 files, 106.8 KB
npm run verify:chrome     →  24/24 automated checks in headless Chromium
```

**Rules implemented: 92**, across six scoring categories.

| Group | Count | File |
|---|---|---|
| Metadata | 17 | `src/audit/rules/registry.ts` |
| Social — Open Graph / Twitter, scored under Metadata | 12 | `src/audit/rules/social-rules.ts` |
| Content | 8 | `src/audit/rules/content-rules.ts` |
| Images — scored under Content | 8 | `src/audit/rules/content-rules.ts` |
| Links | 17 | `src/audit/rules/link-rules.ts` |
| Structured data | 11 | `src/audit/rules/structured-data-rules.ts` |
| Technical | 10 | `src/audit/rules/technical-rules.ts` |
| Performance observations | 9 | `src/audit/rules/technical-rules.ts` |

The registry throws at module load on a duplicate rule id, so a collision fails
the first test that imports it rather than producing a plausible-but-wrong audit.

> The previous handover said "32 rules". The actual count of the accepted
> foundation was 33 (17 metadata + 16 content/image) — an off-by-one in the
> note, not in the code. `RULE_COUNT` is now exported from the registry and
> asserted in tests, so the number cannot drift again.

### What was built this session

| File | Purpose |
|---|---|
| `src/audit/rules/link-rules.ts` | 17 link rules. **No link is ever called broken** — status is always `not_checked`, with the reason stated in the report. |
| `src/audit/rules/social-rules.ts` | 12 Open Graph / Twitter rules, including conflict detection against `<title>`, meta description and canonical. |
| `src/audit/rules/structured-data-rules.ts` | 11 rules: JSON-LD discovery, validity, `@context`, `@type`, block count, `@graph`, duplicate types, declared properties, microdata, RDFa, and an explicit refusal to claim Rich Results validation. |
| `src/audit/rules/technical-rules.ts` | 19 rules across `technical` and `performance`. Timing rules are labelled observations, never Core Web Vitals. |
| `src/audit/scoring/score.ts` | Deterministic engine. Not-applicable and not-checked rules never deduct; a category with nothing to judge is dropped from the overall and its weight redistributed. Clamped 0–100. Carries an explanation, a caveat, per-category summaries, and both severity and status counts. |
| `src/audit/run-audit.ts` | Pure `extraction + timestamp → Audit`. A rule that throws costs one finding, not the report. |
| `src/exports/csv.ts` | Formula-injection protection (`=`, `+`, `-`, `@`, tab, CR), RFC 4180 quoting, UTF-8 BOM. |
| `src/exports/json.ts` | Four-way versioned export. Omits the source of unparseable JSON-LD; carries no browser identifier. |
| `src/exports/filename.ts` | Allow-list filenames — no traversal, no alternate data streams, no RTL-override tricks, no Windows reserved names. |
| `manifest.json` | MV3. Permissions exactly `activeTab`, `scripting`, `storage`, `sidePanel`. No host permissions, no content script, strict CSP with `connect-src 'none'`. |
| `src/background/service-worker.ts` | Side-panel behaviour, injection, and a typed error for every failure mode. |
| `src/content/extract-entry.ts` | Injected on demand only. Idempotent. Reads; never writes. |
| `src/sidepanel/` | React UI: `App.tsx`, `bridge.ts`, `ScorePanel`, `FindingList`, `AboutSection`, `styles.css`. |
| `public/icons/` | Original artwork: `icon.svg`, `logo.svg`, and 16/32/48/128 PNGs rendered from the SVG. |
| `scripts/package.mjs` | Allow-list ZIP builder, dependency-free, byte-reproducible. |
| `scripts/check-no-network.mjs` | Build-time privacy check over the built bundle. |
| `scripts/verify-chrome-load.mjs` | Loads the production build in headless Chromium. |
| `tests/` | 12 files, 410 tests, 14 HTML fixtures. |

### Defects found and fixed in the accepted foundation

Both were found by tests written this session, not by inspection:

1. **A `javascript:` canonical was resolved rather than rejected.** `extractMeta`
   sanitized the canonical as *text* but not as a *URL*, so
   `<link rel="canonical" href="javascript:alert(document.cookie)">` produced a
   resolved value that travelled into the report and the exports. Now the raw
   value is still shown — the user needs to see it — but `canonicalResolved` is
   null, and `meta.canonical.present` fails with "not a usable URL".
2. **`toFinding` discarded an informational severity on a passing outcome.**
   `meta.generator` and the link `rel` rules deliberately return
   `status: 'passed', severity: 'informational'`; the severity was being
   overwritten with `passed`, which made the panel's Informational filter
   meaningless. Both buckets deduct zero, so the score is unaffected.

Small additive changes to the foundation, each covered by tests: `LinkRecord`
gained `insecure` and a `data` kind; `StructuredDataRecord` gained parse-time
observations so rules never re-parse the truncated display copy; `Score` and
`CategoryScore` gained explanations, summaries and status counts;
`contracts.ts` gained the `EXTRACT_PAGE` message and its guard.

### Honesty guarantees, each enforced by a test

- Link status is `not_checked`, never `broken`. A status is only ever reported
  if a completed check actually recorded one.
- Response headers (`X-Robots-Tag`) are reported as not inspected.
- Timings are "observed on this machine, this network, this cache state".
  `perf.field-data` states in the report that nothing here is a Core Web Vital.
- Structured data is checked for validity; rich-result eligibility is explicitly
  not checked, with a link to Google's Rich Results Test.
- The score carries a caveat saying it is not a ranking prediction.
- A zero or negative timing reads as "not recorded yet", never as a good result.

### Privacy — enforced in three places

1. `tests/privacy.test.ts` scans every file under `src/` for network primitives,
   trackers, AI providers, `eval`, `innerHTML` assignment and remote imports.
2. `scripts/check-no-network.mjs` scans the **built bundle** and runs as part of
   `npm run build`, so a build that would ship a network call cannot complete.
3. The manifest CSP sets `connect-src 'none'`; `npm run verify:chrome` confirms
   Chrome enforces the policy by watching it reject an inline script.

Page data lives in `chrome.storage.session` (memory, cleared when Chrome closes)
and never in `local`, `sync`, `localStorage` or IndexedDB.

### ZIP inspection — `artifacts/banksheet-seo-analyzer-v0.1.0.zip`

13 files: `manifest.json`, `background.js`, `content.js`, `sidepanel.html`,
`assets/` (one JS bundle, one shared chunk, one CSS), and `icons/` (four PNGs
plus the two source SVGs). Confirmed absent: `.env`, source maps, `.ts`/`.tsx`
sources, tests, fixtures, `node_modules`, TGZ archives, and development config.
The builder uses an allow-list, so a new unwanted file type is excluded by
default rather than needing a new rule.

### Chrome load verification — 24/24

Headless Chromium (`--headless=new`), unpacked production build. Confirmed: the
manifest is accepted and an extension id assigned; the service worker registers
and starts; the permissions Chrome parsed are exactly the four declared, with no
host permissions and no content script; the side panel renders under the real
CSP; Chrome refuses an inline script, so the CSP is live rather than merely
declared; `content.js` loads as a classic script and is idempotent on
re-injection; the service worker answers a well-formed message with a typed
response and ignores a malformed one; the export download mechanism works; no
console errors.

**Not automatable, and not claimed:** the toolbar click that grants `activeTab`,
and `chrome.sidePanel.open()`. Both need a real user gesture. The manual
checklist is section 3 of `docs/CHROME_STORE_RELEASE.md`.

---

## Slice 3 — complete. Verified by execution.

```
apps/web:   php artisan test        →  201 tests, 201 passed, 566 assertions
            php vendor/bin/pint --test  →  passed
apps/extension:
            npm run lint            →  clean
            npm run typecheck       →  clean
            npm run test            →  462 tests, 462 passed, 13 files (with dist/)
                                       440 passed + 22 skipped on a clean checkout
            npm run build           →  ok; narrowed privacy check passed
            npm run package         →  artifacts/banksheet-seo-analyzer-v0.2.0.zip
                                       13 files, 110.1 KB
            npm run verify:chrome   →  24/24 in headless Chromium
```

Slice 1's 151 tests and Slice 2's rules are unchanged and still inside those
totals: the Laravel suite went 151 → 201 (50 new), the extension suite 410 → 462
(52 new).

### The design decision, made before any code

Slice 3 puts the first hole in a wall Slice 2 built deliberately. Three choices
were settled first, and `docs/PRIVACY_AND_PERMISSIONS.md` was updated **before**
the first line of networking code:

1. **Hand-rolled OAuth 2.0 + PKCE, zero new Composer dependencies.** Packagist is
   unreachable from the build environment, so a package could not have been
   installed or tested here — it would have shipped as unexecuted code. The flow
   is built on Laravel core and every branch of it is under test.
2. **Scores and rule outcomes only.** Saving uploads the URL, the scores, the
   counts, and each rule's id, category, severity and status. No evidence, no
   titles, no anchor text, no explanations, no recommendations.
3. **The host permission is optional.** The extension still holds no standing
   host permission; Chrome asks for `https://seo.banksheet.pro/*` at sign-in and
   not before.

### Server side (`apps/web`)

| File | Purpose |
|---|---|
| `database/migrations/…000600_create_oauth_tables.php` | Clients, auth codes, access and refresh tokens. Only SHA-256 hashes are stored — a database disclosure yields nothing presentable. |
| `database/migrations/…000700_create_audits_table.php` | Saved audits. **No column exists for evidence, explanation, recommendation or any page text** — so uploading content cannot silently start working later. |
| `app/Services/OAuth/PkceService.php` | S256 only. `plain` is rejected outright, not accepted for compatibility. |
| `app/Services/OAuth/AuthorizationCodeService.php` | Single-use 120-second codes bound to client, exact redirect URI and challenge. A replay revokes every token the code produced. |
| `app/Services/OAuth/TokenService.php` | Opaque tokens, not JWTs. Refresh rotation on every use; reusing a rotated token revokes the whole chain. |
| `app/Services/Seo/AuditPayloadValidator.php` | The allow-list. Every key at every depth must be named, and an unknown key is **refused**, not ignored. |
| `app/Http/Middleware/AuthenticateOAuthToken.php` | Bearer guard with per-route scopes. A session cookie deliberately does *not* authenticate this API. |
| `app/Http/Controllers/OAuth/AuthorizationController.php` | Consent screen. An unregistered redirect URI is answered with an error page, never a redirect. |

### Extension side (`apps/extension`)

`src/account/` — `config.ts` (the one place the origin is declared), `pkce.ts`
(WebCrypto), `api.ts` (**the only file that may call `fetch`**), `auth.ts`
(launchWebAuthFlow, token storage, rotation), `payload.ts` (the redacted upload).
`src/sidepanel/components/AccountPanel.tsx` adds sign-in, save and sign-out
without gating anything: remove the account section entirely and analysis,
findings and both exports still work.

Token storage is split on purpose: the refresh token goes to
`chrome.storage.local` so a session survives a browser restart; the access token
lives in `chrome.storage.session`. Page data continues to go nowhere near either.

### Two real bugs the tests caught

Both had the same shape, and neither would have been visible by reading:

1. **Replayed authorization code left its tokens alive.** The revocation ran
   inside the same transaction as the `throw` that reported the replay — so the
   rollback undid it. An attacker would have received an error and kept working
   tokens. The destructive step now happens after the transaction commits.
2. **Reused refresh token left the chain alive**, for exactly the same reason.

A third was subtler: the bearer middleware set `$request->setUserResolver()` but
not the auth guard, so controllers could see the user and `$this->authorize()`
could not — a correctly authenticated request returning a baffling 403.

### How the privacy check was narrowed, not deleted

`scripts/check-no-network.mjs` now runs three passes. `fetch` is permitted in
**one file** and banned in every other source file. XMLHttpRequest, WebSocket,
EventSource, sendBeacon, importScripts, eval, the Function constructor, remote
imports and every tracker reference remain banned everywhere, in source and in
the bundle. Every absolute URL in the built output must be the API origin or a
documentation link. The manifest is checked to still declare
`connect-src https://seo.banksheet.pro` and to hold no standing host permission.
The build fails on any of these.

### Still open on Slice 3

- **`SEO_EXTENSION_REDIRECT_URIS` must be set before sign-in works.** It depends
  on the extension id, which is only known once the package is keyed or
  published. Blank means the client exists but completes no flow — fails closed.
- The end-to-end flow has not been exercised against a **running** server: there
  is no deployment yet. Both halves are tested against their own contracts, and
  the contract is the same document, but that is not the same as one live
  round trip. Do that first after the first deploy.
- The Web Store privacy disclosure changes in two places (authentication
  information now collected; website content still not transmitted) — see
  `docs/PRIVACY_AND_PERMISSIONS.md`. Update the listing **before** shipping 0.2.0.

---

## Environment limitations

**Packagist is still unreachable** (`repo.packagist.org` and `getcomposer.org`
both return `403 CONNECT tunnel failed`). `npm` and the Chromium download work
normally. Consequences:

1. There is still **no `composer.lock`**. `docs/COMPOSER_LOCK_RECOVERY.md` has
   the procedure; it must be generated and reviewed before the first push.
2. `apps/web/vendor/` is **not present in the working copy on disk** — it is
   `.gitignore`d and was never part of any transfer.

### How the Laravel regression was run anyway

`php artisan test` and `pint --test` were executed against a **throwaway copy**
of `apps/web`, using the vendor tree from `_cw_build/vendor.tgz`. That tree
resolves to the exact runtime the Slice 1 baseline recorded — Laravel
**13.14.0**, PHPUnit **12.5.29**, Pint **1.29.1**, PHP **8.4.21** — and every
package satisfies `composer.json`. It also carries packages this app does not
require (Cashier, Socialite, Breeze), so auto-discovery was limited to the
app's own dependency closure, in the throwaway copy only.

```
php artisan test            →  151 tests, 151 passed, 361 assertions
php vendor/bin/pint --test  →  passed
```

**Identical to the Slice 1 baseline.** The application code under test was
byte-identical to what is on disk; `apps/web` was not modified in this session.
Verified afterwards on the device: no file under `apps/web` has a modification
time from this session, and the content hash of the tree (122 files, excluding
`.phpunit.result.cache`) is `ab90383473b5a7679ced9bf1dd6aaf4d` — recorded here
so the next session can check it in one command:

```bat
cd C:\Arifur-work\BankSheet\SEO-BankSheet
:: any POSIX shell: find apps/web -type f -not -name '.phpunit.result.cache' | sort | xargs md5sum | md5sum
```

To reproduce on your own machine, where Packagist is reachable:

```bat
cd C:\Arifur-work\BankSheet\SEO-BankSheet\apps\web
composer install
npm ci
npm run build
php artisan test
vendor\bin\pint --test
```

`npm run build` matters: without `public/build/manifest.json`, 13 feature tests
fail with `ViteManifestNotFoundException` and nothing is wrong with the code.

---

## Versioning

`manifest.json` and `package.json` are both **0.1.0**, and a test asserts they
stay in step. The extension has never shipped, so this is its first version
number; the artifact name follows from it.

Three independent versions travel with every audit and every export:
`SCHEMA_VERSION` 1.0.0, `RULESET_VERSION` 1.0.0, `SCORING_VERSION` 1.0.0. Bump
whichever one's meaning changes — a stored audit has to stay interpretable, and
two audits are only comparable when their scoring versions match.

---

## Housekeeping

`C:\Arifur-work\BankSheet\_to_delete` holds only Claude transfer artifacts
(`df-*.tgz`, `seo-slice*.tgz`, `_probe_demo`, 3.2 MB). The device bridge cannot
delete files, so remove it yourself:

```bat
rmdir /s /q C:\Arifur-work\BankSheet\_to_delete
```

Note the path: `_to_delete` sits at the **BankSheet** level, not inside
`SEO-BankSheet`.

`C:\Arifur-work\BankSheet\_cw_build` holds the transfer archives themselves
(~48 MB, including the `vendor.tgz` used for the regression above). Keep
`vendor.tgz` until `composer install` has run successfully — after that:

```bat
rmdir /s /q C:\Arifur-work\BankSheet\_cw_build
```

No transfer archive sits inside the project source tree. `.gitignore` now
excludes `artifacts/` unanchored — it was `/artifacts/`, which matched only a
directory at the repository root and would have missed
`apps/extension/artifacts/` — and `_to_delete/`.

---

## Resume instructions for the next session

1. Read `docs/ARCHITECTURE.md` first.
2. Confirm the Slice 2 baseline:
   ```
   cd apps/extension
   npm ci && npm run lint && npm run typecheck
   npm run build && npm run test && npm run package && npm run verify:chrome
   ```
   Expect: clean, clean, ok, **462 passed**, ZIP written, **24/24**.
3. Confirm the Slice 1 baseline once Packagist is reachable (commands above).
4. **Slice 4 has not been started.** Before adding to Slice 3, do the one thing
   it could not do here: deploy, set `SEO_EXTENSION_REDIRECT_URIS`, and run one
   real sign-in and one real save against a live server.

### Conventions to keep

- PHPUnit, `public function test_snake_case(): void`, `RefreshDatabase`.
- Business logic in services and policies, never controllers.
- Every tenant query through `visibleTo()` **and** a policy.
- Plan limits only ever via `SeoEntitlementResolver` — never `if ($plan === …)`.
- Extension rules stay pure functions of the extraction snapshot.
- A check that cannot be performed reports `not_checked` and says why. Never
  guess, and never let a gap be laundered into a good score.
- Comments explain *why*, not *what*.
- Pint and ESLint clean before finishing any slice.

---

## Non-negotiables carried forward

- `C:\Arifur-work\BankSheet\docuflow` stays read-only. Not modified this session.
- No commit, no push, no deploy. No Git repository exists in `SEO-BankSheet`.
- No secret copied from anywhere; `.env.example` holds placeholders only.
- No paid SEO/backlink API. No OpenAI call in v1.
- No backlink spam features.
- Extension: no remote code, no `eval`, no secret, no transmission without
  explicit consent.
