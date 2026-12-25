# ClearBuy (v0.1.0 MVP)

A mobile-first, single-page **Buying Verdict Card** web app that turns a product URL or name into recent, independent, exact-variant opinions with explainable sponsor flags, thin-coverage warnings, and non-affiliate price context.

> **Status:** Local MVP build awaiting Human Gate #3 launch approval. Not published or deployed externally.

## Core Guarantees
- **No account. No tracking. No affiliate links.** Zero cookies, zero `localStorage`/`sessionStorage`, zero third-party scripts/fonts/analytics, and `independence.affiliate_links = 0` on every card.
- **Exact-variant separation:** Opinions about sibling variants (e.g., `6 Lite` or `8 Pro` when checking `8 Lite`) are excluded from counts and listed transparently with reason `SIBLING_VARIANT`.
- **Last-12-month recency window:** Only dated opinions within `[as_of - 12 calendar months, as_of]` (inclusive) are counted, displayed newest first. Undated and older posts are excluded and still viewable.
- **Explainable sponsor flags (`SP-01`..`SP-06`):**
  - **Excluded from verdict:** `SP-01` disclosure tags (`#ad`, `#sponsored`, `paid partnership`, etc.), `SP-02` affiliate links/redirect hosts, `SP-03` free/gifted review units, `SP-04` platform paid-promotion metadata.
  - **Shown, not counted:** `SP-05` creator discount codes, `SP-06` brand-owned channels/stores.
  - All flagged sources remain visible in the expandable **Flagged or excluded sources** section with plain-language reasons and exact matched snippets.
- **Thin-coverage badge:** Fewer than **4** independent counted sources or fewer than **2** distinct communities triggers `Thin coverage — treat this as a hint, not a verdict` and forces `Not enough independent coverage`.
- **Non-affiliate price context:** Displays observed page price and stated list/MSRP with CT + ISO timestamps and `Below list price` / `Near list price` / `Above list price` label, with zero outbound buy or commission links.

## Quick Start

```bash
cd /workspace/loop/week-2026-52/builds/clearbuy
npm install
npm run typecheck
npm run build
npm test
```

### Run in Fixture Mode (default)
```bash
npm start
# Opens on http://127.0.0.1:3000 with a visible "Sample data" banner
```

Try pasting `https://shop.example.com/dp/B08WAVELITE?tag=demo-20&utm_source=test` or typing `SoundPeak WaveBuds 8 Lite`.

### Run in Live Mode (optional, gated)
Live Reddit, YouTube Data API v3, and public retail page collectors are disabled by default and gated behind `CLEARBUY_MODE=live`:
```bash
CLEARBUY_MODE=live YOUTUBE_API_KEY=<your-key> PORT=3000 npm start
```
- If `YOUTUBE_API_KEY` is not set, the YouTube collector reports `not_configured`.
- Blocked retail pages (403/429/CAPTCHA/login wall) or blocked Reddit endpoints are never bypassed or retried aggressively; ClearBuy falls back honestly to URL metadata and degraded partial cards.

## HTTP API Surface

| Method | Route | Description |
|---|---|---|
| `GET` | `/` | Mobile-first single-page UI (320 px min width, >=16 px body/input, >=44x44 px tap targets) |
| `GET` | `/healthz` | Returns `{ "ok": true, "mode": "fixture" | "live", "version": "0.1.0" }` |
| `POST` | `/api/v1/verdict` | Accepts `{ "query": string, "variant_hint"?: string, "mode"?: "fixture" | "live" }` (<= 4 KB) and returns a v1.0 Buying Verdict Card JSON |

All other routes (`/c/*`, `/v/*`, `/share`, `/account`, `/billing`, `/alerts`, `/email`, etc.) return `404`.

## License

MIT — see [LICENSE](./LICENSE).
