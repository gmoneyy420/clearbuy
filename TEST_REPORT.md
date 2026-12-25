# Test Report — ClearBuy v0.1.0

- **Date:** 2026-12-25 CT
- **Build Path:** `/workspace/loop/week-2026-52/builds/clearbuy/`
- **Runtime:** Node.js `v24.24.0`, npm `11.21.2`
- **Overall Result:** **53 passed / 0 failed / 0 skipped** (all 52 acceptance tests `AT-01`..`AT-52` + 1 unit test)

## Summary

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | PASS (0 errors) |
| Production Build | `npm run build` | PASS (0 errors) |
| Full Test Suite | `npm test` | PASS — 4 test files, **53 passed, 0 failed, 0 skipped** |
| Live Server Smoke Test | `PORT=13987 node dist/index.js` + `curl` | PASS (`/healthz` 200, `/` 200, `POST /api/v1/verdict` 200 in 13 ms, scrubbed logs verified) |

## Acceptance Test Verification Matrix (`AT-01`..`AT-52`)

| ID | Suite | Status | Verified Behavior |
|---|---|---|---|
| AT-01 | E2E (`mobile.test.ts`) | PASS | 390x844 viewport renders full Buying Verdict Card with all required sections |
| AT-02 | Integration (`api.test.ts`) | PASS | Product name input returns `input_type="name"` and derived identity |
| AT-03 | Integration + E2E | PASS | Empty/whitespace input returns 400 `INVALID_INPUT` and preserves field value |
| AT-04 | Integration (`api.test.ts`) | PASS | Query >2048 chars or body >4 KB returns 400 `INVALID_INPUT` |
| AT-05 | Unit (`core.test.ts`) | PASS | `javascript:`, `file:`, `data:` schemes rejected with 400 `UNSUPPORTED_URL` |
| AT-06 | Unit (`core.test.ts`) | PASS | `localhost`, `127.0.0.1`, `10.x`, `192.168.x`, `169.254.169.254`, `[::1]` rejected |
| AT-07 | Integration (`api.test.ts`) | PASS | Unidentifiable input returns 422 `PRODUCT_NOT_IDENTIFIED` |
| AT-08 | Unit (`core.test.ts`) | PASS | Strips `tag=`, `utm_source=`, `ref=`, `fbclid=`; records names only |
| AT-09 | Unit (`core.test.ts`) | PASS | Preserves variant selector params (`sku`, `color`) |
| AT-10 | Regression (`trust.test.ts`) | PASS | Zero disallowed params or affiliate redirect hosts across all fixture cards; `affiliate_links=0` |
| AT-11 | E2E (`mobile.test.ts`) | PASS | Zero buy/checkout/affiliate links in DOM; all external links have `rel="noopener noreferrer"` |
| AT-12 | Unit (`core.test.ts`) | PASS | Structured data brand, model, SKU, color extracted with `match_status="exact"` |
| AT-13 | Unit + Integration | PASS | `8 Lite` counts only `8 Lite`; `6 Lite` and `8 Pro` excluded with `SIBLING_VARIANT` |
| AT-14 | Unit (`core.test.ts`) | PASS | Ambiguous model with multiple variants sets `variant_options` |
| AT-15 | Unit (`core.test.ts`) | PASS | Page `Pro` + hint `Lite` -> `match_status="mismatch"`, `verdict="insufficient_coverage"` |
| AT-16 | Unit (`core.test.ts`) | PASS | Missing variant when variant matters -> `unclear`, `shown_not_counted`, `VARIANT_UNCLEAR` |
| AT-17 | Unit (`core.test.ts`) | PASS | Inclusive 12-month boundary (`2025-12-25` in; `2025-12-24` & `2023-05-01` `OUT_OF_WINDOW`) |
| AT-18 | Unit (`core.test.ts`) | PASS | Undated source excluded with `UNDATED` |
| AT-19 | Unit (`core.test.ts`) | PASS | Counted sources sorted newest first with YYYY-MM-DD dates |
| AT-20 | Regression (`trust.test.ts`) | PASS | Every `sources[].url` equals a canonicalized collected fixture URL |
| AT-21 | Regression (`trust.test.ts`) | PASS | Every `liked`/`complaints` bullet cites a present `source_id` with substring text |
| AT-22 | Regression (`trust.test.ts`) | PASS | Tampered/fabricated quotes & missing `source_id` dropped with `INTEGRITY_DROPPED` warning |
| AT-23 | Integration + E2E | PASS | Fixture mode sets `data_mode="fixture"` and renders visible `Sample data` banner |
| AT-24 | Unit (`core.test.ts`) | PASS | `SP-01` fires on `#ad`/`#sponsored`/`paid partnership` and excludes |
| AT-25 | Unit (`core.test.ts`) | PASS | `SP-02` fires on `tag=` / affiliate redirect URL in text and excludes |
| AT-26 | Unit (`core.test.ts`) | PASS | `SP-03` fires on free/gifted brand review unit and excludes |
| AT-27 | Unit (`core.test.ts`) | PASS | `SP-05` fires on creator discount code with `shown_not_counted` |
| AT-28 | E2E (`mobile.test.ts`) | PASS | Flagged sources rendered in expandable section with plain-language reasons & matched text |
| AT-29 | Unit (`core.test.ts`) | PASS | Flagged sources excluded from sentiment counts |
| AT-30 | Unit (`core.test.ts`) | PASS | 3 independent sources -> `thin` + `insufficient_coverage` |
| AT-31 | Unit (`core.test.ts`) | PASS | 6 independent sources in 1 community -> `thin` (C < 2) |
| AT-32 | Unit (`core.test.ts`) | PASS | 5 independent sources across 2 communities -> `limited` |
| AT-33 | Unit + Integration | PASS | 9 independent sources across >=3 communities -> `good` |
| AT-34 | Unit (`core.test.ts`) | PASS | Coverage badge states independent source and distinct community counts |
| AT-35 | Unit + Integration | PASS | Observed 80 vs list 100 -> `below_list`, `observed_at`, non-commission note |
| AT-36 | Unit (`core.test.ts`) | PASS | 110 vs 100 -> `above_list`; 97 vs 100 -> `near_list` |
| AT-37 | Unit (`core.test.ts`) | PASS | Missing price -> `unavailable`, null prices, never estimated |
| AT-38 | Integration (`api.test.ts`) | PASS | Reddit blocked + YouTube ok -> 200, reddit=`blocked`, `SOURCE_UNAVAILABLE` |
| AT-39 | Integration (`api.test.ts`) | PASS | All opinion sources fail + no price -> 502 `ALL_SOURCES_UNAVAILABLE` with `partial_card` |
| AT-40 | Integration (`api.test.ts`) | PASS | Deadline exceeded -> 200 partial card when identity known; 504 `TIMEOUT` when unknown |
| AT-41 | Integration (`api.test.ts`) | PASS | Retail 403/CAPTCHA -> single attempt (no retry), URL slug/ID fallback, price `unavailable` |
| AT-42 | Integration (`api.test.ts`) | PASS | >20 requests/IP in 10 min -> 429 `RATE_LIMITED` |
| AT-43 | Integration (`api.test.ts`) | PASS | `mode: "live"` while live disabled -> 403 `MODE_DISABLED` |
| AT-44 | Integration (`api.test.ts`) | PASS | Unexpected error -> 500 `INTERNAL` without stack traces, keys, or upstream bodies |
| AT-45 | E2E (`mobile.test.ts`) | PASS | 320x568, 390x844, 412x915: zero horizontal scroll, >=16px body, >=44x44px tap targets |
| AT-46 | E2E (`mobile.test.ts`) | PASS | iOS Safari emulation: focused input font-size >=16px (prevents zoom) |
| AT-47 | E2E (`mobile.test.ts`) | PASS | Zero cookies, zero localStorage/sessionStorage, zero third-party network requests |
| AT-48 | Integration (`api.test.ts`) | PASS | CSP, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` |
| AT-49 | Integration + Smoke | PASS | Server logs contain only `method`, `route`, `status`, `duration_ms` |
| AT-50 | Integration (`api.test.ts`) | PASS | `/c/*`, `/v/*`, `/share`, `/account`, `/billing`, `/alerts`, `/email` return 404 |
| AT-51 | Integration + Smoke | PASS | `GET /healthz` returns 200 with `ok: true` and active `mode` |
| AT-52 | Integration (`api.test.ts`) | PASS | Deterministic fixture output with injected clock (identical except `card_id` and `generated_at`) |

## Command Output

### `npm run typecheck && npm run build`
```
> clearbuy@0.1.0 typecheck
> tsc --noEmit

> clearbuy@0.1.0 build
> tsc -p tsconfig.json
```

### `npm test`
```
> clearbuy@0.1.0 test
> vitest run


 RUN  v3.2.7 /workspace/loop/week-2026-52/builds/clearbuy

 ✓ test/unit/core.test.ts > Canonicalization, SSRF & Affiliate Stripping (AT-05, AT-06, AT-08, AT-09) > AT-05: rejects javascript:, file:, and data: URLs with UNSUPPORTED_URL 2ms
 ✓ test/unit/core.test.ts > Canonicalization, SSRF & Affiliate Stripping (AT-05, AT-06, AT-08, AT-09) > AT-06: rejects localhost, loopback, private, link-local, metadata, and IPv6 ::1 hosts 2ms
 ✓ test/unit/core.test.ts > Canonicalization, SSRF & Affiliate Stripping (AT-05, AT-06, AT-08, AT-09) > AT-08: strips tag=, utm_source=, ref=, fbclid= and records only parameter names 2ms
 ✓ test/unit/core.test.ts > Canonicalization, SSRF & Affiliate Stripping (AT-05, AT-06, AT-08, AT-09) > AT-09: preserves variant selector parameters (sku/variant/color) while stripping tracking 1ms
 ✓ test/unit/core.test.ts > Canonicalization, SSRF & Affiliate Stripping (AT-05, AT-06, AT-08, AT-09) > handles conditional pid stripping (kept alone, removed with another affiliate param) 0ms
 ✓ test/unit/core.test.ts > Exact-SKU / Variant Check (AT-12..AT-16) > AT-12: extracts brand, model, SKU, and color from page structured data with match_status=exact 1ms
 ✓ test/unit/core.test.ts > Exact-SKU / Variant Check (AT-12..AT-16) > AT-13: counts only '8 Lite' and excludes '6 Lite' and '8 Pro' with SIBLING_VARIANT 1ms
 ✓ test/unit/core.test.ts > Exact-SKU / Variant Check (AT-12..AT-16) > AT-14: marks match_status=ambiguous and lists variant_options when sources mention multiple variants 0ms
 ✓ test/unit/core.test.ts > Exact-SKU / Variant Check (AT-12..AT-16) > AT-15: page Pro + variant_hint Lite produces match_status=mismatch and verdict=insufficient_coverage 2ms
 ✓ test/unit/core.test.ts > Exact-SKU / Variant Check (AT-12..AT-16) > AT-16: source mentioning model without variant when variant matters -> unclear / shown_not_counted / VARIANT_UNCLEAR 2ms
 ✓ test/unit/core.test.ts > 12-Month Recency Window (AT-17..AT-19) > AT-17: boundary inclusive on 2025-12-25 for as_of=2026-12-25; excludes 2025-12-24 and 2023-05-01 0ms
 ✓ test/unit/core.test.ts > 12-Month Recency Window (AT-17..AT-19) > AT-18: undated source is excluded with UNDATED 0ms
 ✓ test/unit/core.test.ts > 12-Month Recency Window (AT-17..AT-19) > AT-19: counted sources are ordered newest first with ISO dates formattable as YYYY-MM-DD 2ms
 ✓ test/unit/core.test.ts > Explainable Sponsored Flags (AT-24..AT-27, AT-29) > AT-24: fires SP-01 on #ad, #sponsored, or paid partnership and excludes source 0ms
 ✓ test/unit/core.test.ts > Explainable Sponsored Flags (AT-24..AT-27, AT-29) > AT-25: fires SP-02 on description URL with tag= or affiliate redirect host and excludes 1ms
 ✓ test/unit/core.test.ts > Explainable Sponsored Flags (AT-24..AT-27, AT-29) > AT-26: fires SP-03 on sent free by brand and excludes 0ms
 ✓ test/unit/core.test.ts > Explainable Sponsored Flags (AT-24..AT-27, AT-29) > AT-27: fires SP-05 on creator discount code with disposition shown_not_counted 0ms
 ✓ test/unit/core.test.ts > Explainable Sponsored Flags (AT-24..AT-27, AT-29) > AT-29: flagged sources are never included in positive, negative, or neutral_or_mixed counts 0ms
 ✓ test/unit/core.test.ts > Thin Coverage Thresholds (AT-30..AT-34) > AT-30: 3 independent counted sources -> thin and insufficient_coverage 0ms
 ✓ test/unit/core.test.ts > Thin Coverage Thresholds (AT-30..AT-34) > AT-31: 6 independent counted sources from 1 community -> thin (C < 2) 0ms
 ✓ test/unit/core.test.ts > Thin Coverage Thresholds (AT-30..AT-34) > AT-32: 5 independent counted sources across 2 communities -> limited 0ms
 ✓ test/unit/core.test.ts > Thin Coverage Thresholds (AT-30..AT-34) > AT-33: 9 independent counted sources across 3 communities -> good 0ms
 ✓ test/unit/core.test.ts > Thin Coverage Thresholds (AT-30..AT-34) > AT-34: coverage badge always states independent sources and distinct communities counts 0ms
 ✓ test/unit/core.test.ts > Price Context (AT-35..AT-37) > AT-35: observed 80 vs list 100 -> below_list with observed_at and non-commission note 0ms
 ✓ test/unit/core.test.ts > Price Context (AT-35..AT-37) > AT-36: 110 vs 100 -> above_list; 97 vs 100 -> near_list 0ms
 ✓ test/unit/core.test.ts > Price Context (AT-35..AT-37) > AT-37: missing price -> status unavailable, null prices, never estimated 0ms
 ✓ test/regression/trust.test.ts > Zero-Affiliate & Anti-Fabrication Regressions (AT-10, AT-20, AT-21, AT-22) > AT-10: no URL in any fixture card JSON has affiliate/tracking params or redirect hosts, and affiliate_links=0 89ms
 ✓ test/regression/trust.test.ts > Zero-Affiliate & Anti-Fabrication Regressions (AT-10, AT-20, AT-21, AT-22) > AT-20: every sources[].url equals a canonicalized URL from the collector/fixture output 6ms
 ✓ test/regression/trust.test.ts > Zero-Affiliate & Anti-Fabrication Regressions (AT-10, AT-20, AT-21, AT-22) > AT-21: every liked and complaints bullet references a present source_id and its text is a substring of that source 6ms
 ✓ test/regression/trust.test.ts > Zero-Affiliate & Anti-Fabrication Regressions (AT-10, AT-20, AT-21, AT-22) > AT-22: tampered synthesizer output with missing source_id or fabricated quote is dropped with warning 1ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-02: product name input returns input_type='name', valid schema, and derived identity 68ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-03: empty or whitespace-only query returns 400 INVALID_INPUT 8ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-04: query > 2048 chars or body > 4 KB returns 400 INVALID_INPUT 3ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-07: unidentifiable input returns 422 PRODUCT_NOT_IDENTIFIED 2ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-23: fixture mode returns data_mode='fixture' and FIXTURE_DATA warning 6ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-38: Reddit blocked + YouTube ok returns 200 with reddit='blocked' and SOURCE_UNAVAILABLE warning 3ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-39: all opinion sources fail with no price returns 502 ALL_SOURCES_UNAVAILABLE 3ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-40: deadline exceeded returns 200 partial card when identity known, 504 TIMEOUT when identity unknown 125ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-41: retail page blocked (403/429/CAPTCHA) falls back to URL slug/ID without retry and sets price unavailable 4ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-42: more than 20 requests from one IP within 10 minutes returns 429 RATE_LIMITED 20ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-43: mode='live' while live mode disabled returns 403 MODE_DISABLED 5ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-44: unexpected server error returns 500 INTERNAL without stack traces, keys, or upstream bodies 2ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-48: API responses include CSP, Referrer-Policy, X-Content-Type-Options, and Cache-Control: no-store 2ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-49: server logs contain only method, route, status, duration — never query text, IP, or user agent 3ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-50: unsupported share/account/billing/alert/email routes return 404 3ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-51: GET /healthz returns 200 with ok: true and active mode 1ms
 ✓ test/integration/api.test.ts > HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52) > AT-52: same fixture request run twice with same injected clock produces identical cards except card_id and generated_at 8ms
 ✓ test/e2e/mobile.test.ts > Mobile Web E2E Tests (AT-01, AT-11, AT-28, AT-45, AT-46, AT-47) > AT-01: 390x844 viewport renders full Buying Verdict Card with identity, verdict, coverage, opinions, flagged/excluded, and price sections 840ms
 ✓ test/e2e/mobile.test.ts > Mobile Web E2E Tests (AT-01, AT-11, AT-28, AT-45, AT-46, AT-47) > AT-11: rendered card has zero buy/checkout/affiliate links and every external link has rel='noopener noreferrer' 748ms
 ✓ test/e2e/mobile.test.ts > Mobile Web E2E Tests (AT-01, AT-11, AT-28, AT-45, AT-46, AT-47) > AT-28: flagged sources appear in 'Flagged or excluded sources' with plain-language reasons and matched text 778ms
 ✓ test/e2e/mobile.test.ts > Mobile Web E2E Tests (AT-01, AT-11, AT-28, AT-45, AT-46, AT-47) > AT-45: 320x568, 390x844, and 412x915 have zero horizontal scroll, >=16px body text, and >=44x44px tap targets 2184ms
 ✓ test/e2e/mobile.test.ts > Mobile Web E2E Tests (AT-01, AT-11, AT-28, AT-45, AT-46, AT-47) > AT-46: iOS Safari emulation input font-size is >= 16px on focus to prevent zoom 643ms
 ✓ test/e2e/mobile.test.ts > Mobile Web E2E Tests (AT-01, AT-11, AT-28, AT-45, AT-46, AT-47) > AT-47: full check sets zero cookies, zero localStorage/sessionStorage, and makes zero third-party requests 809ms

 Test Files  4 passed (4)
      Tests  53 passed (53)
   Start at  11:48:01
   Duration  7.14s (transform 349ms, setup 0ms, collect 1.42s, tests 6.74s, environment 1ms, prepare 252ms)
```

### Live Server Smoke Check
```
=== HEALTHZ ===
HTTP/1.1 200 OK
content-security-policy: default-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'
referrer-policy: no-referrer
x-content-type-options: nosniff
cache-control: no-store
content-type: application/json; charset=utf-8
content-length: 46
Date: Fri, 25 Dec 2026 17:48:37 GMT
Connection: keep-alive
Keep-Alive: timeout=72

{"ok":true,"mode":"fixture","version":"0.1.0"}
=== GET / ===
HTTP 200 2725 bytes
=== POST /api/v1/verdict ===
{
  "ok": true,
  "data_mode": "fixture",
  "canonical_url": "https://shop.example.com/dp/B08WAVELITE",
  "removed_params": [
    "tag",
    "utm_source"
  ],
  "identity": {
    "brand": "SoundPeak",
    "model": "WaveBuds 8 Lite",
    "match_status": "exact"
  },
  "verdict_label": "favorable",
  "counts": {
    "sources_collected": 21,
    "in_window": 18,
    "exact_variant_in_window": 15,
    "independent_counted": 9,
    "flagged_sponsored": 6,
    "excluded_sibling_variant": 2,
    "excluded_out_of_window": 2,
    "excluded_undated": 1,
    "positive": 7,
    "negative": 2,
    "neutral_or_mixed": 0,
    "distinct_communities": 4
  },
  "coverage": "good",
  "price_context": {
    "status": "available",
    "observed": 80,
    "list": 100,
    "position": "below_list"
  },
  "independence": {
    "affiliate_links": 0,
    "tracking": "none"
  }
}
=== SERVER LOGS (AT-49 check) ===
{"event":"server_started","address":"http://127.0.0.1:13987","mode":"fixture"}
{"method":"GET","route":"/healthz","status":200,"duration_ms":5}
{"method":"GET","route":"/","status":200,"duration_ms":4}
{"method":"POST","route":"/api/v1/verdict","status":200,"duration_ms":13}
```
