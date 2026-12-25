import { describe, expect, it } from "vitest";
import {
  isAffiliateRedirectHost,
  stripAffiliateAndTrackingParams,
  urlHasAnyDisallowedParamOrHost
} from "../../src/canonicalize/index.js";
import { assembleBuyingVerdictCard, runIntegrityCheck } from "../../src/card/index.js";
import { loadFixtureCatalog } from "../../src/collectors/fixture.js";
import { createServer } from "../../src/server.js";
import type { BuyingVerdictCard } from "../../src/types.js";

const FIXED_CLOCK = () => new Date("2026-12-25T16:00:00.000Z");

describe("Zero-Affiliate & Anti-Fabrication Regressions (AT-10, AT-20, AT-21, AT-22)", () => {
  it("AT-10: no URL in any fixture card JSON has affiliate/tracking params or redirect hosts, and affiliate_links=0", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const catalog = loadFixtureCatalog();

    for (const entry of catalog.entries) {
      if (entry.id === "all-down") continue;
      const query = entry.match_urls[0]
        ? `https://${entry.match_urls[0]}?tag=bad-20&utm_source=test&fbclid=xyz`
        : entry.match_names[0]!;
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/verdict",
        payload: { query }
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { ok: true; card: BuyingVerdictCard };
      const card = body.card;

      expect(card.independence.affiliate_links).toBe(0);
      expect(card.independence.tracking).toBe("none");

      const allUrls: string[] = [];
      if (card.input.canonical_url) allUrls.push(card.input.canonical_url);
      if (card.price_context.observed_price_source_url) {
        allUrls.push(card.price_context.observed_price_source_url);
      }
      if (card.price_context.list_price_source_url) {
        allUrls.push(card.price_context.list_price_source_url);
      }
      for (const s of card.sources) {
        allUrls.push(s.url);
      }

      for (const u of allUrls) {
        expect(urlHasAnyDisallowedParamOrHost(u)).toBe(false);
        expect(isAffiliateRedirectHost(u)).toBe(false);
      }
    }
    await app.close();
  });

  it("AT-20: every sources[].url equals a canonicalized URL from the collector/fixture output", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const catalog = loadFixtureCatalog();
    const waveEntry = catalog.entries.find((e) => e.id === "wavebuds-8-lite")!;

    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "https://shop.example.com/dp/B08WAVELITE" }
    });
    expect(res.statusCode).toBe(200);
    const { card } = res.json() as { ok: true; card: BuyingVerdictCard };

    const expectedUrls = new Set(
      waveEntry.sources
        .filter((s) => !isAffiliateRedirectHost(s.url))
        .map((s) => stripAffiliateAndTrackingParams(s.url).canonicalUrl)
    );
    const rawById = new Map(waveEntry.sources.map((s) => [s.source_id, `${s.title}\n${s.text}`]));
    const cardSourceIds = new Set(card.sources.map((s) => s.source_id));

    // AT-20
    for (const s of card.sources) {
      expect(expectedUrls.has(s.url)).toBe(true);
    }

    await app.close();
  });

  it("AT-21: every liked and complaints bullet references a present source_id and its text is a substring of that source", async () => {
    const app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    const catalog = loadFixtureCatalog();
    const waveEntry = catalog.entries.find((e) => e.id === "wavebuds-8-lite")!;

    const res = await app.inject({
      method: "POST",
      url: "/api/v1/verdict",
      payload: { query: "https://shop.example.com/dp/B08WAVELITE" }
    });
    expect(res.statusCode).toBe(200);
    const { card } = res.json() as { ok: true; card: BuyingVerdictCard };

    const rawById = new Map(waveEntry.sources.map((s) => [s.source_id, `${s.title}\n${s.text}`]));
    const cardSourceIds = new Set(card.sources.map((s) => s.source_id));

    expect(card.liked.length).toBeGreaterThan(0);
    expect(card.complaints.length).toBeGreaterThan(0);
    for (const b of [...card.liked, ...card.complaints]) {
      expect(cardSourceIds.has(b.source_id)).toBe(true);
      const sourceText = rawById.get(b.source_id) ?? "";
      expect(sourceText.includes(b.text)).toBe(true);
    }

    await app.close();
  });

  it("AT-22: tampered synthesizer output with missing source_id or fabricated quote is dropped with warning", () => {
    const rawSources = [
      {
        source_id: "real-1",
        platform: "reddit" as const,
        url: "https://www.reddit.com/r/headphones/comments/real1/review/",
        title: "WaveBuds 8 Lite review",
        text: "Battery life is solid and fit stays secure during walks.",
        published_at: "2026-11-01T10:00:00.000Z",
        community_or_channel: "r/headphones"
      }
    ];

    const card = assembleBuyingVerdictCard({
      canonical: {
        raw_query: "SoundPeak WaveBuds 8 Lite",
        input_type: "name",
        canonical_url: null,
        removed_params: [],
        retailer_product_id: null,
        slug_text: null
      },
      identity: {
        brand: "SoundPeak",
        model: "WaveBuds 8 Lite",
        sku: null,
        variant: { name: "8 Lite", attributes: {} },
        retailer_product_id: null,
        match_status: "exact",
        match_notes: [],
        variant_options: []
      },
      rawSources,
      retailPage: null,
      sourceStatus: [],
      dataMode: "fixture",
      asOf: FIXED_CLOCK(),
      overrideBullets: {
        liked: [
          { text: "Battery life is solid and fit stays secure during walks.", source_id: "real-1" },
          { text: "Fabricated quote never present in source.", source_id: "real-1" },
          { text: "Quote referencing nonexistent source.", source_id: "ghost-999" }
        ],
        complaints: []
      }
    });

    expect(card.liked).toHaveLength(1);
    expect(card.liked[0]?.text).toBe("Battery life is solid and fit stays secure during walks.");
    expect(card.warnings.some((w) => w.code === "INTEGRITY_DROPPED")).toBe(true);

    // Also verify tampered source URL is dropped
    const check = runIntegrityCheck({
      sources: [
        ...card.sources,
        {
          ...card.sources[0]!,
          source_id: "fake-url-src",
          url: "https://invented.example.com/fake-post"
        }
      ],
      liked: card.liked,
      complaints: [],
      collectedRawSources: rawSources
    });
    expect(check.sources.some((s) => s.source_id === "fake-url-src")).toBe(false);
    expect(check.droppedCount).toBe(1);
  });
});
