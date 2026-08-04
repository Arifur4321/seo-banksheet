# Chrome Web Store release — BankSheet SEO Analyzer

**Version:** 0.1.0 · **Artifact:** `apps/extension/artifacts/banksheet-seo-analyzer-v0.1.0.zip`

Everything needed to take this from a built ZIP to a published listing. Read
`PRIVACY_AND_PERMISSIONS.md` alongside it — the Privacy tab in the dashboard is
answered entirely from that file.

---

## 1. Build the package

```bash
cd apps/extension
npm ci
npm run lint         # eslint, zero warnings tolerated
npm run typecheck    # tsc --noEmit
npm run test         # vitest
npm run build        # tsc + two vite passes + the privacy check
npm run package      # writes artifacts/banksheet-seo-analyzer-v<version>.zip
```

`npm run build` runs `scripts/check-no-network.mjs` over the built output and
fails the build if it finds a network primitive, a tracker reference, remote
code, or an unexpected absolute URL. A build that would ship a network call
cannot complete.

`npm run package` builds the ZIP from an **allow-list**, not a deny-list. Only
`.js`, `.html`, `.css`, `.json`, `.png`, `.svg` and `.woff2` files from `dist/`
are admitted, and it refuses to write an archive that is missing the manifest,
`background.js`, `content.js`, `sidepanel.html`, or any icon the manifest points
at. It prints every file included and every file excluded.

The ZIP is byte-reproducible: entries are sorted and timestamps fixed, so the
same `dist/` always produces the same archive.

---

## 2. Verify the artifact before uploading

```bash
cd apps/extension
unzip -l artifacts/banksheet-seo-analyzer-v0.1.0.zip
```

Expected contents — 13 files, nothing else:

```
assets/contracts-<hash>.js
assets/sidepanel-<hash>.js
assets/sidepanel-<hash>.css
background.js
content.js
icons/icon-16.png
icons/icon-32.png
icons/icon-48.png
icons/icon-128.png
icons/icon.svg
icons/logo.svg
manifest.json
sidepanel.html
```

Confirm, by inspection:

- [ ] `manifest.json` is valid JSON, `manifest_version: 3`, version matches the filename
- [ ] permissions are exactly `activeTab`, `scripting`, `storage`, `sidePanel`
- [ ] no `host_permissions`, no `<all_urls>`, no `content_scripts`
- [ ] production JavaScript only — minified, no readable source tree
- [ ] no `.map` source maps
- [ ] no `.env` or any dotfile
- [ ] no test files, no `tests/`, no fixture HTML
- [ ] no `node_modules`
- [ ] no `.ts`/`.tsx` source files
- [ ] no `.tgz` or nested archive
- [ ] no development configuration (`vite.config.ts`, `eslint.config.js`, `tsconfig.json`)
- [ ] every icon path in the manifest resolves to a file in the archive

The package script asserts most of these itself and exits non-zero on failure;
the checklist is for the human signing the release.

---

## 3. Load and test locally

### Automated (what CI can do)

```bash
npm run verify:chrome
```

Loads the unpacked `dist/` in headless Chromium and checks 24 things: the
manifest is accepted, the service worker registers and starts, the permissions
Chrome parsed match the ones declared, the side panel renders under the real
Content Security Policy, Chrome refuses an inline script (proving the CSP is
live, not just declared), the injected extractor parses as a classic script and
is idempotent on re-injection, the service worker answers a well-formed message
with a typed response and ignores a malformed one, and the export download
mechanism works.

If the environment cannot launch a browser the script exits with status 2 and
says so. It never reports a pass it did not earn.

### Manual (what automation cannot do)

Two things require a real user gesture and must be checked by hand. Chrome grants
`activeTab` only on a genuine click, and `chrome.sidePanel.open()` likewise.

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select `apps/extension/dist`.
4. Confirm the card shows **BankSheet SEO Analyzer 0.1.0** with **no errors**.
5. Click **service worker** on the card — DevTools opens with no exception.
6. Pin the extension to the toolbar.
7. Navigate to an ordinary website.
8. Click the BankSheet SEO icon. **The side panel opens.**
9. Confirm the panel shows the page's URL, the local-processing notice, and an
   **Analyze this page** button — and that **no analysis has started**.
10. Press **Analyze this page**. Progress appears, then the score and findings.
11. Check the score, the six category scores, the finding counts, the severity
    and category filters, and the search box.
12. Expand a finding: evidence and a recommended fix appear. Press **Copy
    recommendation** and paste it somewhere.
13. Press **Export JSON**, then **Export CSV**. Both download. Open the CSV in
    Excel or LibreOffice and confirm no cell is interpreted as a formula.
14. Press **Re-analyze**, then **Reset**.
15. With the panel open, navigate to `chrome://extensions`. The panel shows the
    unsupported-page state and explains why.
16. Open DevTools on the panel (right-click → Inspect). **No console errors.**
17. In DevTools → Network, press Analyze again and confirm **no request is made**.

Step 17 is the one to do slowly. It is the product's central claim.

---

## 4. Store listing copy

### Name

```
BankSheet SEO Analyzer
```

### Short description (132 characters max)

```
Audit any page's on-page SEO in your browser's side panel. 92 checks, evidence for every finding, and nothing ever uploaded.
```

*(122 characters.)*

### Detailed description

```
BankSheet SEO Analyzer audits the on-page SEO of a web page you choose — and it
does the whole job inside your browser. Nothing is uploaded, no account is
needed, and the extension has no access to any site until you ask it to look.

Open the side panel, press Analyze, and you get 92 checks across six categories:

• Metadata — title, description, canonical, robots, charset, viewport, language,
  favicon, meta refresh, plus Open Graph and Twitter/X card tags
• Content — H1 usage, heading hierarchy, empty and duplicate headings, word
  count, a readability estimate, term frequency, and image alt text, dimensions,
  lazy loading, formats and mixed content
• Links — internal and external classification, empty links, unresolvable URLs,
  javascript: and data: hrefs, generic anchor text, image-only links,
  inconsistent duplicate links, HTTP links on HTTPS pages, nofollow, sponsored
  and ugc, target="_blank" without rel="noopener", placeholder anchors, and
  mail and telephone links
• Structured data — JSON-LD discovery, JSON validity, @context and @type,
  multiple blocks, @graph, duplicate types, declared properties, plus microdata
  and RDFa detection
• Technical — HTTPS, mixed content, canonical consistency, DOM size, duplicate
  element ids, language tag validity, viewport zoom blocking, hreflang,
  pagination hints and iframes
• Performance observations — script, stylesheet and inline-style counts,
  render-blocking resources, resource weight, and navigation timing

Every finding explains why it matters, quotes the evidence from your page, and
suggests a fix you can copy. Export the whole audit as versioned JSON or as CSV.

WHAT IT WILL NOT DO

It will not tell you a link is broken. Checking that means requesting every
destination, which needs permission to reach any site on the web and would send
your outbound links to third-party servers. Those links are reported as "not
checked" instead — never as "broken".

It will not present a load time as a Core Web Vital. What an extension can
measure is one load, on your machine, on your connection, with your cache warm.
Core Web Vitals come from real visitors over 28 days. The report says so.

It will not claim your structured data qualifies for a rich result. It checks
that your JSON-LD is well-formed and points you at Google's Rich Results Test
for the question only Google can answer.

And the score is not a ranking prediction. It measures how closely the page
follows widely-agreed technical practice. No tool can predict rankings from one
page's markup, and this one does not pretend to.

PRIVACY

• Everything runs locally. No page data is transmitted anywhere.
• No analytics, no telemetry, no advertising, no tracking.
• No account and no sign-in.
• Permissions: activeTab, scripting, storage, sidePanel. No permanent access to
  any website.
• Results are held in session memory and cleared when Chrome closes.
• No remotely hosted code. Everything runs from the package.
```

### Category

Developer Tools

### Language

English (UK)

---

## 5. Graphic assets

### Store icon — required

- 128×128 PNG, no alpha padding, no rounded-corner overlay.
- Ships as `icons/icon-128.png`, generated from `public/icons/icon.svg`.
- Original artwork drawn for this project. No competitor asset, stock image or
  third-party mark is used anywhere.

### Screenshots — required, 1 to 5

1280×800 or 640×400 PNG or JPEG. No alpha channel. At least one is mandatory;
five is better. Suggested set, in order:

1. The panel showing an overall score with the category breakdown, beside a real
   page.
2. An expanded finding showing evidence and a recommended fix.
3. The severity and category filters with the search box in use.
4. The "Not checked" link-status finding with its explanation visible — this is
   the honesty differentiator and worth showing.
5. The unsupported-page state on `chrome://extensions`.

Do not include a browser frame, a mocked-up device, or any text promising
rankings. Do not show a real customer's site without permission.

### Small promo tile — optional but recommended

440×280 PNG or JPEG, no alpha. Logo plus a single line, for example
"On-page SEO audits that stay on your machine."

### Marquee promo tile — optional, featured placement only

1400×560 PNG or JPEG, no alpha.

---

## 6. Manual release checklist

Work top to bottom. Do not skip the regression step.

- [ ] `npm run lint` — clean
- [ ] `npm run typecheck` — clean
- [ ] `npm run test` — all green, count recorded in `HANDOVER.md`
- [ ] `npm run build` — succeeds, privacy check passes
- [ ] `npm run verify:chrome` — all automated checks pass
- [ ] Manual browser checklist in section 3 completed, including step 17
- [ ] `npm run package` — ZIP written, contents match section 2
- [ ] Version bumped in **both** `manifest.json` and `package.json`, and they match
- [ ] `SCHEMA_VERSION` / `RULESET_VERSION` / `SCORING_VERSION` bumped if their
      meaning changed — a stored audit must stay interpretable
- [ ] `HANDOVER.md` updated with the real numbers from this run
- [ ] Laravel regression green: `php artisan test` and `./vendor/bin/pint --test`
- [ ] Store listing copy pasted from section 4
- [ ] Privacy tab answered from `PRIVACY_AND_PERMISSIONS.md`
- [ ] Screenshots produced to section 5 spec
- [ ] Single-purpose statement matches the description
- [ ] Every permission justification entered in the dashboard
- [ ] Upload the ZIP, save the draft, and re-read the generated permission
      warnings — if Chrome shows a warning you did not expect, stop and find out
      why before submitting
- [ ] Submit for review

Review typically takes a few days and can take considerably longer when
permissions change between versions. Since this extension requests no host
permissions, the common cause of a long review does not apply.

---

## 7. After publishing

- Record the assigned extension ID; it is needed for OAuth in Slice 3.
- Keep the exact ZIP that was published — reproducing a build months later from
  a moved dependency is avoidable pain.
- Watch the Web Store dashboard for review feedback rather than email alone.
- When the hosted crawler arrives, the extension's "not checked" links become an
  explicit opt-in feature. That will change the privacy disclosure, and the
  disclosure must be updated **before** the feature ships, not after.
