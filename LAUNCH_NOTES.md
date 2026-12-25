# ClearBuy v0.1.0 — Launch Notes (Human Gate #3 Review)

- **Build path:** `/workspace/loop/week-2026-52/builds/clearbuy/`
- **Date:** 2026-12-25 CT
- **Publish status:** **Strictly local & unpublished.** Nothing has been pushed to GitHub, published to npm, deployed to Netlify/AWS, or posted on X.

## What Was Built
Clean-room 1-week MVP of **ClearBuy**: a single-page, mobile-first Node.js + TypeScript web app (`Fastify` + vanilla HTML/CSS/JS) that takes a product URL or name and produces a grounded, zero-affiliate Buying Verdict Card.

## Confirmation of Human Gate #2 Defaults
1. **Automated Verdict Card:** Built as an automated card with no email capture field, no `$4.99/mo` prompt, and no share-button logging.
2. **Fixture Mode Default + Live Mode Behind `CLEARBUY_MODE=live`:** Default mode serves deterministic local fixtures from `fixtures/catalog.json` with a visible `Sample data` banner. Live retail, Reddit, and YouTube Data API v3 adapters are implemented behind `CLEARBUY_MODE=live` and reject `mode: "live"` with `403 MODE_DISABLED` when disabled.
3. **Thin-Coverage Thresholds:** `thin` when `< 4` independent counted sources or `< 2` distinct communities (forcing `Not enough independent coverage`); `limited` for `4-7` sources across `>= 2` communities; `good` for `>= 8` sources across `>= 2` communities.
4. **Sponsor Flags `SP-01`..`SP-06`:** `SP-01` (disclosure tags), `SP-02` (affiliate links/redirects), `SP-03` (free/gifted units), and `SP-04` (paid-promotion markers) are excluded from verdict counts; `SP-05` (creator discount codes) and `SP-06` (brand-owned channels) are shown without counting. Every flagged source stays visible in the expandable section with plain-language reasons and exact matched text.
5. **Non-Affiliate Price Context:** Shows observed page price and stated list/MSRP with CT + ISO timestamps and `below_list` / `near_list` / `above_list` / `unknown` labels, with zero outbound buy or affiliate links (`independence.affiliate_links = 0`).

## Verification Summary
- **Typecheck (`npm run typecheck`):** Passed (0 errors)
- **Build (`npm run build`):** Passed (0 errors)
- **Automated Tests (`npm test`):** **53 passed / 0 failed / 0 skipped** — all **52 acceptance tests (`AT-01`..`AT-52`)** plus 1 conditional `pid` unit test passed across unit, integration, trust regression, and Playwright mobile E2E suites.
- **Live Server Smoke Test:** Verified compiled `dist/index.js` on `/healthz`, `/`, and `POST /api/v1/verdict` (13 ms response, security headers present, scrubbed logs verified), then cleanly stopped.

## Caveats & Known Limits
- **Browser engines on this Linux container:** Mobile E2E tests (`AT-01`, `AT-11`, `AT-28`, `AT-45`, `AT-46`, `AT-47`) ran in real headless Chrome (`/usr/bin/google-chrome`) across `320x568`, `390x844` (with iOS Safari UA + touch emulation), and `412x915` viewports. Native WebKit/iOS Safari and Firefox Mobile binaries are not installed on this container.
- **Live Reddit/YouTube collection:** Not exercised against live external endpoints during acceptance (per Gate #2 default); requires `CLEARBUY_MODE=live` and a user-supplied `YOUTUBE_API_KEY` when enabled.
- **Transitive dev-dependency audit notices:** `npm audit` reported standard transitive warnings in dev tooling; all runtime and dev dependencies are MIT or Apache-2.0.

## Human Gate #3 Checklist (Awaiting Garrett's Approval)
- [ ] Approve local build review (`/workspace/loop/week-2026-52/builds/clearbuy/`)
- [ ] Decide whether to keep local or approve exact external destination (GitHub repo / Netlify / etc.) and exact launch copy
- [ ] Decide whether to provide `YOUTUBE_API_KEY` for live-mode smoke testing
