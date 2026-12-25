# Changelog

All notable changes to ClearBuy are documented in this file.

## [0.1.0] - 2026-12-25

### Added
- **Single-page mobile-first Web UI (`GET /`)**: Paste a product URL or type a product name (with optional version/size/color hint) and receive a structured Buying Verdict Card with no account, no cookies, no browser storage, and no third-party requests.
- **HTTP API (`GET /healthz`, `POST /api/v1/verdict`)**: Strict 4 KB JSON body limit, 20 req / 10 min per-IP in-memory rate limiter, 15 s overall server deadline, security headers (CSP, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`), and scrubbed server logs (method, route, status, duration only).
- **URL Canonicalizer & SSRF Guard**: Rejects non-http(s) schemes, private/loopback/link-local/metadata IPs, and affiliate redirect hosts; strips all §6.5 affiliate and tracking parameters while preserving variant selector parameters.
- **Exact-SKU & Variant Matcher**: Separates sibling variants (e.g., `8 Lite` vs `6 Lite` / `8 Pro`), detects ambiguous variants with confirmation chips, and flags page-vs-hint mismatches.
- **Last-12-Month Recency Filter**: Inclusive 12-calendar-month window using an injectable clock; excludes out-of-window and undated sources; sorts counted opinions newest first.
- **Explainable Sponsor Rules (`SP-01`..`SP-06`)**: Excludes disclosed ads (`SP-01`), affiliate links/redirects (`SP-02`), gifted/free review units (`SP-03`), and paid-promotion markers (`SP-04`); shows without counting creator discount codes (`SP-05`) and brand-owned channels (`SP-06`). Every flagged source stays visible with plain-language reasons and matched text.
- **Thin-Coverage Warning Badge**: Forces `Not enough independent coverage` when fewer than 4 independent counted sources or fewer than 2 distinct communities exist; shows `Limited coverage` (4–7 sources across >=2 communities) and `Good coverage` (>=8 sources across >=2 communities).
- **Non-Affiliate Price Context**: Observed page price and stated list/MSRP with timestamps and `below_list` / `near_list` / `above_list` / `unknown` labels; zero outbound buy or affiliate links.
- **Fixture Mode (default) & Live Adapters**: Deterministic local fixture catalog with a visible `Sample data` banner by default; live retail, Reddit, and YouTube Data API v3 collectors gated behind `CLEARBUY_MODE=live`.
- **Automated Test Suite**: All 52 acceptance tests (`AT-01`..`AT-52`) passing across unit, integration, trust regression, and Playwright mobile E2E suites.
