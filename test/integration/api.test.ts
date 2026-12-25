import { describe, expect, it } from "vitest";
import { createServer, type SafeLogEntry } from "../../src/server.js";
import { BuyingVerdictCardSchema, type BuyingVerdictCard } from "../../src/types.js";
import type { CollectorSuite } from "../../src/collectors/types.js";

const FIXED_CLOCK = () => new Date("2026-12-25T16:00:00.000Z");

describe("HTTP API Integration Tests (AT-02..AT-04, AT-07, AT-23, AT-38..AT-44, AT-48..AT-52)", () => {
  it("AT-02: product name input returns input_type='name', valid schema, and derived identity", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "SoundPeak WaveBuds 8 Lite" }
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: true; card: BuyingVerdictCard };
    expect(BuyingVerdictCardSchema.parse(body.card)).toBeTruthy();
    expect(body.card.input.input_type).toBe("name");
    expect(body.card.identity.brand).toBe("SoundPeak");
    expect(body.card.identity.model).toBe("WaveBuds 8 Lite");
    await app.close();
  });

  it("AT-03: empty or whitespace-only query returns 400 INVALID_INPUT", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    for (const q of ["", "   \t\n  "]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/verdict",
        payload: { query: q }
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("INVALID_INPUT");
    }
    await app.close();
  });

  it("AT-04: query > 2048 chars or body > 4 KB returns 400 INVALID_INPUT", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });

    const longQueryRes = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "a".repeat(2049) }
    });
    expect(longQueryRes.statusCode).toBe(400);
    expect(longQueryRes.json().error.code).toBe("INVALID_INPUT");

    const hugeBodyRes = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ query: "SoundPeak", pad: "x".repeat(5000) })
    });
    expect(hugeBodyRes.statusCode).toBe(400);
    expect(hugeBodyRes.json().error.code).toBe("INVALID_INPUT");
    await app.close();
  });

  it("AT-07: unidentifiable input returns 422 PRODUCT_NOT_IDENTIFIED", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "???" }
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("PRODUCT_NOT_IDENTIFIED");
    await app.close();
  });

  it("AT-23: fixture mode returns data_mode='fixture' and FIXTURE_DATA warning", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "https://shop.example.com/dp/B08WAVELITE" }
    });
    expect(res.statusCode).toBe(200);
    const { card } = res.json() as { ok: true; card: BuyingVerdictCard };
    expect(card.data_mode).toBe("fixture");
    expect(card.warnings.some((w) => w.code === "FIXTURE_DATA")).toBe(true);
    // Verify AT-13, AT-33, AT-35 end-to-end on flagship fixture
    expect(card.coverage.level).toBe("good");
    expect(card.verdict.label).toBe("favorable");
    expect(card.verdict.counts.excluded_sibling_variant).toBe(2);
    expect(card.price_context.position).toBe("below_list");
    await app.close();
  });

  it("AT-38: Reddit blocked + YouTube ok returns 200 with reddit='blocked' and SOURCE_UNAVAILABLE warning", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "QuietVac S2" }
    });
    expect(res.statusCode).toBe(200);
    const { card } = res.json() as { ok: true; card: BuyingVerdictCard };
    expect(card.source_status.find((s) => s.collector === "reddit")?.status).toBe("blocked");
    expect(card.source_status.find((s) => s.collector === "youtube")?.status).toBe("ok");
    expect(card.warnings.some((w) => w.code === "SOURCE_UNAVAILABLE")).toBe(true);
    await app.close();
  });

  it("AT-39: all opinion sources fail with no price returns 502 ALL_SOURCES_UNAVAILABLE", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "GhostBrand Down99" }
    });
    expect(res.statusCode).toBe(502);
    const body = res.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("ALL_SOURCES_UNAVAILABLE");
    expect(body.partial_card).toBeTruthy();
    await app.close();
  });

  it("AT-40: deadline exceeded returns 200 partial card when identity known, 504 TIMEOUT when identity unknown", async () => {
    const slowSuite: CollectorSuite = {
      retailPage: {
        name: "retail_page",
        async fetchPage() {
          await new Promise((r) => setTimeout(r, 300));
          return { page: null, status: "ok" };
        }
      },
      reddit: {
        name: "reddit",
        async collect() {
          await new Promise((r) => setTimeout(r, 300));
          return { sources: [], status: "ok" };
        }
      },
      youtube: {
        name: "youtube",
        async collect() {
          await new Promise((r) => setTimeout(r, 300));
          return { sources: [], status: "ok" };
        }
      }
    };

    const app = createServer({
      mode: "fixture",
      clock: FIXED_CLOCK,
      overallDeadlineMs: 60,
      fixtureCollectors: slowSuite,
      logSink: () => {}
    });

    // Known identity (name query) -> 200 partial card with timeout statuses
    const resKnown = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "SoundPeak WaveBuds 8 Lite" }
    });
    expect(resKnown.statusCode).toBe(200);
    const knownCard = resKnown.json().card as BuyingVerdictCard;
    expect(knownCard.source_status.every((s) => s.status === "timeout")).toBe(true);

    // Unknown identity (bare URL with no slug/id) -> 504 TIMEOUT
    const resUnknown = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "https://shop.example.com/" }
    });
    expect(resUnknown.statusCode).toBe(504);
    expect(resUnknown.json().error.code).toBe("TIMEOUT");
    await app.close();
  });

  it("AT-41: retail page blocked (403/429/CAPTCHA) falls back to URL slug/ID without retry and sets price unavailable", async () => {
    let retailCalls = 0;
    const blockedRetailSuite: CollectorSuite = {
      retailPage: {
        name: "retail_page",
        async fetchPage() {
          retailCalls++;
          return { page: null, status: "blocked", note: "HTTP 403 CAPTCHA" };
        }
      },
      reddit: {
        name: "reddit",
        async collect() {
          return { sources: [], status: "ok" };
        }
      },
      youtube: {
        name: "youtube",
        async collect() {
          return { sources: [], status: "ok" };
        }
      }
    };

    const app = createServer({
      mode: "fixture",
      clock: FIXED_CLOCK,
      fixtureCollectors: blockedRetailSuite,
      logSink: () => {}
    });

    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "https://blocked.example.com/products/soundpeak-wavebuds-8-lite/SP884422" }
    });
    expect(res.statusCode).toBe(200);
    expect(retailCalls).toBe(1); // No repeated retry
    const { card } = res.json() as { ok: true; card: BuyingVerdictCard };
    expect(card.identity.retailer_product_id).toBe("SP884422");
    expect(card.identity.brand?.toLowerCase()).toBe("soundpeak");
    expect(card.price_context.status).toBe("unavailable");
    expect(card.source_status.find((s) => s.collector === "retail_page")?.status).toBe("blocked");
    await app.close();
  });

  it("AT-42: more than 20 requests from one IP within 10 minutes returns 429 RATE_LIMITED", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    for (let i = 0; i < 20; i++) {
      const okRes = await app.inject({
        method: "POST",
        url: "/api/v1/verdict",
        remoteAddress: "203.0.113.10",
        payload: { query: "GlowLamp Mini" }
      });
      expect(okRes.statusCode).toBe(200);
    }
    const limitedRes = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      remoteAddress: "203.0.113.10",
      payload: { query: "GlowLamp Mini" }
    });
    expect(limitedRes.statusCode).toBe(429);
    expect(limitedRes.json().error.code).toBe("RATE_LIMITED");
    await app.close();
  });

  it("AT-43: mode='live' while live mode disabled returns 403 MODE_DISABLED", async () => {
    const app = createServer({
      mode: "fixture",
      liveEnabled: false,
      clock: FIXED_CLOCK,
      logSink: () => {}
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "SoundPeak WaveBuds 8 Lite", mode: "live" }
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("MODE_DISABLED");
    await app.close();
  });

  it("AT-44: unexpected server error returns 500 INTERNAL without stack traces, keys, or upstream bodies", async () => {
    const app = createServer({
      mode: "fixture",
      clock: FIXED_CLOCK,
      injectUnexpectedError: true,
      logSink: () => {}
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "SoundPeak WaveBuds 8 Lite" }
    });
    expect(res.statusCode).toBe(500);
    const body = res.json();
    expect(body.error.code).toBe("INTERNAL");
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("sk_live_");
    expect(serialized).not.toContain("upstream body");
    expect(serialized).not.toContain("at ");
    await app.close();
  });

  it("AT-48: API responses include CSP, Referrer-Policy, X-Content-Type-Options, and Cache-Control: no-store", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "GlowLamp Mini" }
    });
    expect(res.headers["content-security-policy"]).toBe(
      "default-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
    );
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["set-cookie"]).toBeUndefined();
    await app.close();
  });

  it("AT-49: server logs contain only method, route, status, duration — never query text, IP, or user agent", async () => {
    const logs: SafeLogEntry[] = [];
    const app = createServer({
      mode: "fixture",
      clock: FIXED_CLOCK,
      logSink: (entry) => logs.push(entry)
    });

    await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      remoteAddress: "198.51.100.42",
      headers: { "user-agent": "SecretBrowser/99.9" },
      payload: { query: "SuperSecretProductQueryXYZ" }
    });

    expect(logs.length).toBeGreaterThan(0);
    const dumped = JSON.stringify(logs);
    expect(dumped).not.toContain("SuperSecretProductQueryXYZ");
    expect(dumped).not.toContain("198.51.100.42");
    expect(dumped).not.toContain("SecretBrowser");
    expect(Object.keys(logs[0]!).sort()).toEqual(["duration_ms", "method", "route", "status"]);
    await app.close();
  });

  it("AT-50: unsupported share/account/billing/alert/email routes return 404", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const disallowed = [
      "/c/test-slug",
      "/v/test-slug",
      "/share",
      "/account",
      "/billing",
      "/alerts",
      "/email"
    ];
    for (const path of disallowed) {
      const res = await app.inject({ method: "GET", url: path });
      expect(res.statusCode).toBe(404);
    }
    await app.close();
  });

  it("AT-51: GET /healthz returns 200 with ok: true and active mode", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, mode: "fixture", version: "0.1.0" });
    await app.close();
  });

  it("AT-52: same fixture request run twice with same injected clock produces identical cards except card_id and generated_at", async () => {
    let call = 0;
    const steppingClock = () => {
      call++;
      return call <= 2
        ? new Date("2026-12-25T16:00:00.000Z")
        : new Date("2026-12-25T16:00:05.000Z");
    };
    // Use fixed as_of via identical clock per request
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const r1 = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "https://shop.example.com/dp/B08WAVELITE" }
    });
    const r2 = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "https://shop.example.com/dp/B08WAVELITE" }
    });
    const c1 = r1.json().card as BuyingVerdictCard;
    const c2 = r2.json().card as BuyingVerdictCard;
    expect(c1.card_id).not.toBe(c2.card_id);
    const stripMeta = (c: BuyingVerdictCard) => {
      const { card_id: _id, generated_at: _gen, ...rest } = c;
      return rest;
    };
    expect(stripMeta(c1)).toEqual(stripMeta(c2));
    void steppingClock;
    await app.close();
  });
});
