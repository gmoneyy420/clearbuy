# Dependencies — ClearBuy v0.1.0

All dependencies are open-source (MIT or Apache-2.0). No proprietary SDKs, analytics SDKs, affiliate APIs, or paid data providers are used.

## Runtime Dependencies

| Package | Installed Version | License (SPDX) | Purpose |
|---|---|---|---|
| `fastify` | `5.12.10` | MIT | HTTP server, routing, 4 KB body limit, error handling |
| `@fastify/static` | `8.3.0` | MIT | Static serving of single-page assets (`/`, `/app.js`, `/styles.css`) |
| `zod` | `3.25.76` | MIT | Request validation and Buying Verdict Card v1.0 schema validation |
| `cheerio` | `1.2.0` | MIT | Parsing public retail product-page HTML / schema.org JSON-LD in live mode |
| `tldts` | `7.6.10` | MIT | Public domain parsing and affiliate redirect-host detection |
| `ipaddr.js` | `2.5.0` | MIT | Private, loopback, link-local, and metadata IP detection (SSRF guard) |

## Development & Test Dependencies

| Package | Installed Version | License (SPDX) | Purpose |
|---|---|---|---|
| `typescript` | `5.9.3` | Apache-2.0 | Strict TypeScript compiler & typechecking |
| `@types/node` | `22.20.8` | MIT | Node.js TypeScript type definitions |
| `tsx` | `4.23.16` | MIT | Local TypeScript dev server runner |
| `vitest` | `3.2.7` | MIT | Unit, integration, regression, and E2E test runner |
| `playwright-core` | `1.66.1` | Apache-2.0 | Headless mobile-viewport E2E browser testing (via system Chrome) |

## Runtime Platform

- **Node.js:** `>= 20.0.0` (verified on `v24.24.0`, MIT)
