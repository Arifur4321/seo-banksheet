# Privacy and permissions — BankSheet SEO Analyzer

**Extension version:** 0.1.0 · **Ruleset:** 1.0.0 · **Scoring model:** 1.0.0

This document is the reference for the Chrome Web Store privacy disclosures and
for anyone asking what the extension actually does with their data. Every claim
here is enforced by a test or a build-time check, not merely asserted — the
enforcement point is named next to each claim.

---

## The one-sentence version

The extension reads the page you explicitly ask it to analyze, scores it on your
own machine, and sends nothing anywhere.

---

## Single-purpose statement

> BankSheet SEO Analyzer performs an on-page SEO audit of the single web page a
> user explicitly chooses to analyze, and presents the results in the browser's
> side panel.

That is the whole product. It has no second function: no account, no
synchronisation, no background monitoring, no content modification, no
advertising, and no data collection of any kind.

---

## Permission justification

The extension requests four permissions and no host permissions.

| Permission | Why it is needed | What would break without it |
|---|---|---|
| `activeTab` | Grants temporary read access to the one tab the user invoked the extension on, and only after they invoked it. This is what allows the audit to read the rendered page. | The extension could not read any page at all. |
| `scripting` | Injects the extractor into that tab with `chrome.scripting.executeScript`, once, when the user presses **Analyze**. | No extraction, so no audit. |
| `storage` | Keeps the most recent audit in `chrome.storage.session` so reopening the panel does not discard results. Session storage is held in memory and cleared when Chrome closes. | Results would vanish whenever the panel lost focus. |
| `sidePanel` | Opens the user interface in Chrome's side panel, next to the page being audited. | There would be nowhere to show the report. |

### What is deliberately not requested

- **No `host_permissions`, and no `<all_urls>`.** The extension holds no standing
  access to any site. `activeTab` is granted per-invocation and revoked by
  Chrome when the tab navigates — which is why the panel sometimes asks you to
  click the toolbar icon again. That prompt is the permission model working.
- **No declared content script.** Nothing runs on any page until the user
  presses Analyze. Verified in `tests/manifest.test.ts` and by loading the built
  extension in Chromium (`npm run verify:chrome`).
- **No `tabs` permission.** The extension does not read your tab list or browsing
  history. It can see the address of the one tab you invoked it on, and only
  while `activeTab` is granted.
- **No `webRequest`, `cookies`, `history`, `bookmarks`, `downloads`,
  `nativeMessaging`, or `management`.**
- **No `web_accessible_resources`.** No page on the web can load any file from
  this extension.
- **No `externally_connectable`.** No other extension or website can send it
  messages.

---

## Data handling

### What is collected

Nothing is collected. There is no server, no endpoint, no telemetry, no analytics
and no crash reporter.

### What is processed, and where

When you press **Analyze**, the extension reads the rendered DOM of the current
tab and builds a sanitized snapshot: metadata, headings, visible text statistics,
images, links, social tags, structured data and a few performance counters. That
snapshot is scored in the side panel — a page inside the extension itself. All of
it happens in your browser's memory. Nothing crosses the network.

### What is stored, and for how long

| Data | Where | Lifetime |
|---|---|---|
| The most recent audit | `chrome.storage.session` | Cleared when Chrome closes, and by pressing **Reset**. Never written to disk. |

Nothing is written to `chrome.storage.local`, `chrome.storage.sync`,
`localStorage` or IndexedDB. Enforced by `tests/privacy.test.ts`.

### What leaves your machine

Only what you export yourself. **Export JSON** and **Export CSV** write a file to
your own downloads folder through the browser's normal download mechanism. Those
files go nowhere else.

---

## How the no-network claim is enforced

Three independent layers, because a promise in a document is worth nothing:

1. **Source scan** — `tests/privacy.test.ts` reads every file under `src/` and
   fails the suite if it finds `fetch`, `XMLHttpRequest`, `WebSocket`,
   `EventSource`, `sendBeacon`, `importScripts`, `eval`, the `Function`
   constructor, a remote dynamic import, `innerHTML`/`outerHTML` assignment,
   `dangerouslySetInnerHTML`, `document.write`, or a reference to any analytics,
   advertising or AI-provider host.
2. **Bundle scan** — `scripts/check-no-network.mjs` applies the same checks to
   the built output, which is what Chrome actually runs and what a store
   reviewer actually reads. It also rejects any absolute URL that is not on a
   short documentation allow-list. It runs as part of `npm run build`, so a
   build that would ship a network call cannot complete.
3. **Content Security Policy** — the manifest sets
   `connect-src 'none'` for extension pages. Even if a network call somehow
   existed, Chrome would refuse it. `npm run verify:chrome` confirms Chrome
   enforces the policy by watching it reject an inline script.

The extension bundles no remote code, loads no external script, and uses no
`eval`. Everything it runs ships inside the package.

---

## What the extension is careful not to claim

Honesty about limits is a feature here, not a disclaimer:

- **Link status codes are never guessed.** Checking whether a link is broken
  means requesting every destination, which would need permission to reach any
  host on the web and would disclose your outbound links to third-party servers.
  The extension does not do that, so every link is reported as **“Not checked”**
   — never as “Broken”.
- **Response headers are not read.** An `X-Robots-Tag` header can block indexing
  invisibly. The extension analyses the rendered page and makes no request of its
  own, so it reports that check as not performed.
- **Nothing here is a Core Web Vital.** Timings come from one load, on your
  machine, on your connection, with your cache. Core Web Vitals are field data
  collected from real visitors over 28 days. The report says so where the numbers
  appear.
- **Structured data is checked for validity, not for rich-result eligibility.**
  Only Google can answer the second question; the report links to the Rich
  Results Test rather than guessing.
- **The score is not a ranking prediction.** It measures adherence to
  widely-agreed technical practice, and says so next to every score.

---

## Store privacy disclosure checklist

Use these answers in the Web Store Developer Dashboard → Privacy tab.

| Field | Answer |
|---|---|
| Single purpose | As stated above. |
| `activeTab` justification | Reads the rendered DOM of the one tab the user explicitly asks to analyze. No standing access. |
| `scripting` justification | Injects the extraction script into that tab, once, on the user's explicit action. |
| `storage` justification | Caches the latest audit in session storage so the panel survives losing focus. Cleared when Chrome closes. |
| `sidePanel` justification | The user interface is a side panel. |
| Remote code | **No.** All code is bundled in the package. |
| Personally identifiable information | **Not collected.** |
| Health information | **Not collected.** |
| Financial and payment information | **Not collected.** |
| Authentication information | **Not collected.** |
| Personal communications | **Not collected.** |
| Location | **Not collected.** |
| Web history | **Not collected.** The extension sees only the address of the tab you invoke it on. |
| User activity | **Not collected.** |
| Website content | Read locally to produce the audit; **never transmitted or stored off-device.** |
| Sold to third parties | **No.** |
| Used or transferred for purposes unrelated to the single purpose | **No.** |
| Used or transferred to determine creditworthiness or for lending | **No.** |

All three developer-programme certifications can be affirmed truthfully.

---

## Slice 3 — signing in and saving audits

This section was written **before** the first line of networking code, and the
implementation was built to match it. It describes an optional feature: the
extension continues to work fully without an account, and a user who never signs
in is in exactly the position described above — no network access, no requests,
nothing transmitted.

### What changes when you sign in

Signing in is an explicit action. It opens a Chrome-managed authorization window
on `seo.banksheet.pro`, where you approve access while signed in to your own
account. The extension never sees your password.

The extension requests permission to reach `https://seo.banksheet.pro/*` as an
**optional** host permission, asked for at the moment you first sign in and not
before. Until then the extension holds no host permission at all, exactly as in
Slice 2. Signing out revokes the tokens server-side; you can also remove the host
permission from `chrome://extensions` and the extension returns to fully offline
behaviour.

### The authorization flow

OAuth 2.0 authorization code with PKCE, `S256` only — the `plain` challenge
method is rejected outright rather than accepted for compatibility. The
extension is a **public client**: it holds no client secret, because a secret
shipped inside a downloadable extension is not a secret.

| Property | Value |
|---|---|
| Grant | Authorization code + PKCE (`S256` required) |
| Client type | Public, first-party, no secret |
| Redirect URI | `https://<extension-id>.chromiumapp.org/`, exact-matched against a server-side allow-list |
| Authorization code | Single use, 120 seconds, bound to client, redirect URI and code challenge |
| Access token | 30 minutes, opaque, stored server-side as a SHA-256 hash |
| Refresh token | 30 days, **rotated on every use**; reusing a rotated token revokes the whole chain |
| Scopes | `profile:read`, `audits:read`, `audits:write` |

Tokens are opaque random values, never JWTs carrying claims the client could
read or a reviewer would have to trust. The server stores only hashes, so a
database disclosure does not yield usable tokens.

### What is uploaded when you save an audit

**Scores and rule outcomes only.** Specifically:

| Uploaded | Not uploaded |
|---|---|
| The page URL and its host | Any page text |
| Overall score and the six category scores | Titles, meta descriptions, headings |
| Severity and status counts | Anchor text, link lists, image lists |
| For each rule: its id, category, severity and status | Evidence strings of any kind |
| Schema, ruleset and scoring versions | Structured-data payloads |
| The timestamp of the analysis | Recommendations and explanations |

That is enough to answer "is this page better than last month?" without your
page content leaving the machine. The findings, their evidence and their
recommended fixes stay local, and remain available through the JSON and CSV
exports, which are unchanged.

**The server enforces this too.** The save endpoint rejects any payload
containing an evidence, explanation, recommendation or raw-content field, with a
`payload_not_minimal` error. This is deliberate belt-and-braces: if a future
version of the extension — or a modified copy of it — tried to upload page text,
the server refuses it. The guarantee does not depend on the client behaving.

### What the network layer looks like

All outbound traffic goes through **one file**, `src/account/api.ts`. It is the
only place in the extension where `fetch` may appear, and
`scripts/check-no-network.mjs` was narrowed rather than removed: every other
prohibition still stands, `fetch` outside that module still fails the build, and
any request to an origin other than the configured API base still fails the
build. The extension-page CSP moves from `connect-src 'none'` to
`connect-src https://seo.banksheet.pro`, which is the narrowest value that
permits the feature.

### Store disclosure changes

The Web Store privacy answers in the table above change in exactly two places
once Slice 3 ships:

- **Authentication information** — now *collected*: an OAuth token identifying
  your account. Used solely to associate saved audits with it.
- **Website content** — still **not transmitted**. Scores and rule outcomes are
  derived measurements, not content; no page text is uploaded.

Everything else stays as stated. Nothing is sold, nothing is shared with third
parties, and no analytics or advertising code exists in the package.

---

## Contact and reporting

Privacy questions and security reports should go to the address published on the
Web Store listing. Security issues will be acknowledged within five working days.

---

## Verifying these claims yourself

```bash
cd apps/extension
npm ci
npm run lint
npm run typecheck
npm run test           # source-level privacy assertions run here
npm run build          # bundle-level privacy check runs here
npm run verify:chrome  # loads the built extension in Chromium
```

Or read the code: the whole Chrome API surface the panel uses is in
`src/sidepanel/bridge.ts`, on one screen, with no network method on it.
