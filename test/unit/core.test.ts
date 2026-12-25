import { describe, expect, it } from "vitest";
import {
  canonicalizeInput,
  stripAffiliateAndTrackingParams
} from "../../src/canonicalize/index.js";
import { resolveProductIdentity } from "../../src/identity/index.js";
import { evaluateRecency } from "../../src/recency/index.js";
import { evaluateSponsorFlags } from "../../src/sponsor/index.js";
import { buildPriceContext, computePricePosition } from "../../src/price/index.js";
import { computeCoverage, synthesizeVerdict } from "../../src/verdict/index.js";
import {
  detectVariantOptionsFromSources,
  matchSourceVariant
} from "../../src/variant/index.js";
import { assembleBuyingVerdictCard } from "../../src/card/index.js";
import type { CardSource, ProductIdentity, RawSource } from "../../src/types.js";

const AS_OF = new Date("2026-12-25T16:00:00.000Z");

describe("Canonicalization, SSRF & Affiliate Stripping (AT-05, AT-06, AT-08, AT-09)", () => {
  it("AT-05: rejects javascript:, file:, and data: URLs with UNSUPPORTED_URL", () => {
    for (const bad of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/html,<script>alert(1)</script>"
    ]) {
      expect(() => canonicalizeInput(bad)).toThrowError(
        expect.objectContaining({ statusCode: 400, code: "UNSUPPORTED_URL" })
      );
    }
  });

  it("AT-06: rejects localhost, loopback, private, link-local, metadata, and IPv6 ::1 hosts", () => {
    const blockedUrls = [
      "http://localhost/product/123",
      "http://127.0.0.1/product/123",
      "http://10.0.0.1/product/123",
      "http://192.168.1.50/product/123",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/product/123"
    ];
    for (const url of blockedUrls) {
      expect(() => canonicalizeInput(url)).toThrowError(
        expect.objectContaining({ statusCode: 400, code: "UNSUPPORTED_URL" })
      );
    }
  });

  it("AT-08: strips tag=, utm_source=, ref=, fbclid= and records only parameter names", () => {
    const raw =
      "https://shop.example.com/dp/B08WAVELITE/ref=sr_1_1?tag=secret-20&utm_source=social&ref=nav&fbclid=fbSecret999&_encoding=UTF8";
    const result = canonicalizeInput(raw);
    expect(result.input_type).toBe("url");
    expect(result.canonical_url).toBe("https://shop.example.com/dp/B08WAVELITE?_encoding=UTF8");
    expect(result.removed_params).toEqual(
      expect.arrayContaining(["ref", "tag", "utm_source", "fbclid"])
    );
    // Ensure no values leaked into removed_params
    expect(result.removed_params.join(",")).not.toContain("secret-20");
    expect(result.removed_params.join(",")).not.toContain("fbSecret999");
  });

  it("AT-09: preserves variant selector parameters (sku/variant/color) while stripping tracking", () => {
    const raw =
      "https://shop.example.com/product/wavebuds?sku=SP-WB8L-BLK&color=black&utm_medium=cpc&gclid=abc123";
    const { canonicalUrl, removedParams } = stripAffiliateAndTrackingParams(raw);
    expect(canonicalUrl).toBe("https://shop.example.com/product/wavebuds?sku=SP-WB8L-BLK&color=black");
    expect(removedParams).toEqual(["utm_medium", "gclid"]);
  });

  it("handles conditional pid stripping (kept alone, removed with another affiliate param)", () => {
    const alone = stripAffiliateAndTrackingParams("https://shop.example.com/p?pid=8899");
    expect(alone.canonicalUrl).toBe("https://shop.example.com/p?pid=8899");

    const withAff = stripAffiliateAndTrackingParams("https://shop.example.com/p?pid=8899&aff_id=42");
    expect(withAff.canonicalUrl).toBe("https://shop.example.com/p");
    expect(withAff.removedParams).toEqual(["pid", "aff_id"]);
  });
});

describe("Exact-SKU / Variant Check (AT-12..AT-16)", () => {
  it("AT-12: extracts brand, model, SKU, and color from page structured data with match_status=exact", () => {
    const canonical = canonicalizeInput("https://shop.example.com/dp/B08WAVELITE");
    const identity = resolveProductIdentity(canonical, {
      url: "https://shop.example.com/dp/B08WAVELITE",
      brand: "SoundPeak",
      model: "WaveBuds 8 Lite",
      sku: "SP-WB8L-BLK",
      variant_name: "8 Lite",
      attributes: { color: "Midnight Black" }
    });
    expect(identity.brand).toBe("SoundPeak");
    expect(identity.model).toBe("WaveBuds 8 Lite");
    expect(identity.sku).toBe("SP-WB8L-BLK");
    expect(identity.variant.attributes.color).toBe("Midnight Black");
    expect(identity.match_status).toBe("exact");
  });

  it("AT-13: counts only '8 Lite' and excludes '6 Lite' and '8 Pro' with SIBLING_VARIANT", () => {
    const identity: ProductIdentity = {
      brand: "SoundPeak",
      model: "WaveBuds 8 Lite",
      sku: "SP-WB8L-BLK",
      variant: { name: "8 Lite", attributes: {} },
      retailer_product_id: "B08WAVELITE",
      match_status: "exact",
      match_notes: [],
      variant_options: []
    };

    expect(
      matchSourceVariant(identity, {
        title: "SoundPeak WaveBuds 8 Lite review",
        text: "The WaveBuds 8 Lite are comfortable."
      })
    ).toBe("exact");
    expect(
      matchSourceVariant(identity, {
        title: "SoundPeak WaveBuds 6 Lite long-term thoughts",
        text: "My WaveBuds 6 Lite lasted two years."
      })
    ).toBe("sibling_variant");
    expect(
      matchSourceVariant(identity, {
        title: "SoundPeak WaveBuds 8 Pro Full Review",
        text: "The WaveBuds 8 Pro adds wireless charging."
      })
    ).toBe("sibling_variant");
  });

  it("AT-14: marks match_status=ambiguous and lists variant_options when sources mention multiple variants", () => {
    const identity: ProductIdentity = {
      brand: "Kettler",
      model: "PourPro",
      sku: null,
      variant: { name: null, attributes: {} },
      retailer_product_id: null,
      match_status: "exact",
      match_notes: [],
      variant_options: []
    };
    const sources: RawSource[] = [
      {
        source_id: "1",
        platform: "reddit",
        url: "https://www.reddit.com/r/coffee/comments/1/mini/",
        title: "Kettler PourPro Mini review",
        text: "PourPro Mini heats fast.",
        published_at: "2026-10-01T10:00:00.000Z",
        community_or_channel: "r/coffee"
      },
      {
        source_id: "2",
        platform: "reddit",
        url: "https://www.reddit.com/r/tea/comments/2/max/",
        title: "Kettler PourPro Max review",
        text: "PourPro Max holds more water.",
        published_at: "2026-10-02T10:00:00.000Z",
        community_or_channel: "r/tea"
      }
    ];
    const options = detectVariantOptionsFromSources(identity, sources);
    expect(options).toEqual(["Max", "Mini"]);
  });

  it("AT-15: page Pro + variant_hint Lite produces match_status=mismatch and verdict=insufficient_coverage", () => {
    const canonical = canonicalizeInput("https://shop.example.com/dp/B08WAVEPRO");
    const identity = resolveProductIdentity(
      canonical,
      {
        url: "https://shop.example.com/dp/B08WAVEPRO",
        brand: "SoundPeak",
        model: "WaveBuds 8 Pro",
        variant_name: "8 Pro"
      },
      "Lite"
    );
    expect(identity.match_status).toBe("mismatch");
    expect(identity.match_notes.join(" ")).toContain("8 Pro");
    expect(identity.match_notes.join(" ")).toContain("Lite");

    const card = assembleBuyingVerdictCard({
      canonical,
      identity,
      rawSources: [],
      retailPage: null,
      sourceStatus: [],
      dataMode: "fixture",
      asOf: AS_OF
    });
    expect(card.verdict.label).toBe("insufficient_coverage");
  });

  it("AT-16: source mentioning model without variant when variant matters -> unclear / shown_not_counted / VARIANT_UNCLEAR", () => {
    const identity: ProductIdentity = {
      brand: "SoundPeak",
      model: "WaveBuds 8 Lite",
      sku: null,
      variant: { name: "8 Lite", attributes: {} },
      retailer_product_id: null,
      match_status: "exact",
      match_notes: [],
      variant_options: []
    };
    const canonical = canonicalizeInput("SoundPeak WaveBuds 8 Lite");
    const card = assembleBuyingVerdictCard({
      canonical,
      identity,
      rawSources: [
        {
          source_id: "u1",
          platform: "reddit",
          url: "https://www.reddit.com/r/earbuds/comments/u1/wavebuds/",
          title: "SoundPeak WaveBuds quick thoughts",
          text: "SoundPeak WaveBuds sound fine for podcasts.",
          published_at: "2026-08-01T10:00:00.000Z",
          community_or_channel: "r/earbuds"
        }
      ],
      retailPage: null,
      sourceStatus: [],
      dataMode: "fixture",
      asOf: AS_OF
    });
    expect(card.sources[0]?.variant_match).toBe("unclear");
    expect(card.sources[0]?.disposition).toBe("shown_not_counted");
    expect(card.sources[0]?.disposition_reasons).toContain("VARIANT_UNCLEAR");
  });
});

describe("12-Month Recency Window (AT-17..AT-19)", () => {
  it("AT-17: boundary inclusive on 2025-12-25 for as_of=2026-12-25; excludes 2025-12-24 and 2023-05-01", () => {
    expect(evaluateRecency({ published_at: "2026-01-10T10:00:00.000Z" }, AS_OF).in_window).toBe(true);
    expect(evaluateRecency({ published_at: "2025-12-25T00:00:00.000Z" }, AS_OF).in_window).toBe(true);

    const dec24 = evaluateRecency({ published_at: "2025-12-24T23:59:59.000Z" }, AS_OF);
    expect(dec24.in_window).toBe(false);
    expect(dec24.reason).toBe("OUT_OF_WINDOW");

    const old2023 = evaluateRecency({ published_at: "2023-05-01T12:00:00.000Z" }, AS_OF);
    expect(old2023.in_window).toBe(false);
    expect(old2023.reason).toBe("OUT_OF_WINDOW");
  });

  it("AT-18: undated source is excluded with UNDATED", () => {
    const res = evaluateRecency({ published_at: null }, AS_OF);
    expect(res.in_window).toBe(false);
    expect(res.reason).toBe("UNDATED");
    expect(res.date_precision).toBe("unknown");
  });

  it("AT-19: counted sources are ordered newest first with ISO dates formattable as YYYY-MM-DD", () => {
    const canonical = canonicalizeInput("SoundPeak WaveBuds 8 Lite");
    const identity = resolveProductIdentity(canonical, null);
    const card = assembleBuyingVerdictCard({
      canonical,
      identity,
      rawSources: [
        {
          source_id: "older",
          platform: "reddit",
          url: "https://www.reddit.com/r/earbuds/comments/1/older/",
          title: "WaveBuds 8 Lite older",
          text: "WaveBuds 8 Lite are solid.",
          published_at: "2026-02-01T10:00:00.000Z",
          community_or_channel: "r/earbuds"
        },
        {
          source_id: "newer",
          platform: "reddit",
          url: "https://www.reddit.com/r/headphones/comments/2/newer/",
          title: "WaveBuds 8 Lite newer",
          text: "WaveBuds 8 Lite are comfortable.",
          published_at: "2026-11-15T10:00:00.000Z",
          community_or_channel: "r/headphones"
        }
      ],
      retailPage: null,
      sourceStatus: [],
      dataMode: "fixture",
      asOf: AS_OF
    });
    const counted = card.sources.filter((s) => s.disposition === "counted");
    expect(counted.map((s) => s.source_id)).toEqual(["newer", "older"]);
    expect(counted[0]?.published_at?.slice(0, 10)).toBe("2026-11-15");
    expect(counted[1]?.published_at?.slice(0, 10)).toBe("2026-02-01");
  });
});

describe("Explainable Sponsored Flags (AT-24..AT-27, AT-29)", () => {
  const baseIdentity: ProductIdentity = {
    brand: "SoundPeak",
    model: "WaveBuds 8 Lite",
    sku: null,
    variant: { name: "8 Lite", attributes: {} },
    retailer_product_id: null,
    match_status: "exact",
    match_notes: [],
    variant_options: []
  };

  it("AT-24: fires SP-01 on #ad, #sponsored, or paid partnership and excludes source", () => {
    const res = evaluateSponsorFlags(
      {
        source_id: "s1",
        platform: "youtube",
        url: "https://www.youtube.com/watch?v=sp1",
        title: "WaveBuds 8 Lite Review #sponsored",
        text: "Paid partnership with SoundPeak #ad",
        published_at: "2026-11-01T00:00:00.000Z",
        community_or_channel: "TechChannel"
      },
      baseIdentity
    );
    expect(res.flagged).toBe(true);
    expect(res.action).toBe("exclude");
    expect(res.rules.some((r) => r.rule_id === "SP-01" && r.matched_text.length > 0)).toBe(true);
  });

  it("AT-25: fires SP-02 on description URL with tag= or affiliate redirect host and excludes", () => {
    const res = evaluateSponsorFlags(
      {
        source_id: "s2",
        platform: "youtube",
        url: "https://www.youtube.com/watch?v=sp2",
        title: "WaveBuds 8 Lite Unboxing",
        text: "Grab it here: https://shop.example.com/dp/B08WAVELITE?tag=creator-20",
        published_at: "2026-11-01T00:00:00.000Z",
        community_or_channel: "DealDesk"
      },
      baseIdentity
    );
    expect(res.flagged).toBe(true);
    expect(res.action).toBe("exclude");
    expect(res.rules.some((r) => r.rule_id === "SP-02" && r.matched_text.includes("tag=creator-20"))).toBe(true);
  });

  it("AT-26: fires SP-03 on sent free by brand and excludes", () => {
    const res = evaluateSponsorFlags(
      {
        source_id: "s3",
        platform: "reddit",
        url: "https://www.reddit.com/r/earbuds/comments/sp3/review/",
        title: "WaveBuds 8 Lite",
        text: "These were sent free by the brand for review.",
        published_at: "2026-11-01T00:00:00.000Z",
        community_or_channel: "r/earbuds"
      },
      baseIdentity
    );
    expect(res.flagged).toBe(true);
    expect(res.action).toBe("exclude");
    expect(res.rules.some((r) => r.rule_id === "SP-03")).toBe(true);
  });

  it("AT-27: fires SP-05 on creator discount code with disposition shown_not_counted", () => {
    const res = evaluateSponsorFlags(
      {
        source_id: "s5",
        platform: "youtube",
        url: "https://www.youtube.com/watch?v=sp5",
        title: "WaveBuds 8 Lite Setup",
        text: "Use my code WAVE15 for 15% off at checkout.",
        published_at: "2026-11-01T00:00:00.000Z",
        community_or_channel: "AlexAudio"
      },
      baseIdentity
    );
    expect(res.flagged).toBe(true);
    expect(res.action).toBe("shown_not_counted");
    expect(res.rules.some((r) => r.rule_id === "SP-05" && r.matched_text.includes("WAVE15"))).toBe(true);
  });

  it("AT-29: flagged sources are never included in positive, negative, or neutral_or_mixed counts", () => {
    const flaggedSource: CardSource = {
      source_id: "sp1",
      platform: "youtube",
      url: "https://www.youtube.com/watch?v=sp1",
      title: "Ad",
      published_at: "2026-11-01T00:00:00.000Z",
      date_precision: "day",
      community_or_channel: "AdChan",
      variant_match: "exact",
      sentiment: "positive",
      sponsor: {
        flagged: true,
        rules: [{ rule_id: "SP-01", reason: "Disclosure tag found: '#ad'", matched_text: "#ad" }]
      },
      disposition: "excluded",
      disposition_reasons: ["SPONSORED"]
    };
    const { verdict } = synthesizeVerdict({
      identity: baseIdentity,
      sources: [flaggedSource],
      pricePosition: "unknown"
    });
    expect(verdict.counts.flagged_sponsored).toBe(1);
    expect(verdict.counts.positive).toBe(0);
    expect(verdict.counts.negative).toBe(0);
    expect(verdict.counts.neutral_or_mixed).toBe(0);
    expect(verdict.counts.independent_counted).toBe(0);
  });
});

describe("Thin Coverage Thresholds (AT-30..AT-34)", () => {
  it("AT-30: 3 independent counted sources -> thin and insufficient_coverage", () => {
    const cov = computeCoverage(3, 2);
    expect(cov.level).toBe("thin");
    expect(cov.badge_text).toContain("3 independent sources");
  });

  it("AT-31: 6 independent counted sources from 1 community -> thin (C < 2)", () => {
    const cov = computeCoverage(6, 1);
    expect(cov.level).toBe("thin");
    expect(cov.badge_text).toContain("1 community");
  });

  it("AT-32: 5 independent counted sources across 2 communities -> limited", () => {
    const cov = computeCoverage(5, 2);
    expect(cov.level).toBe("limited");
    expect(cov.badge_text).toContain("Limited coverage");
  });

  it("AT-33: 9 independent counted sources across 3 communities -> good", () => {
    const cov = computeCoverage(9, 3);
    expect(cov.level).toBe("good");
    expect(cov.badge_text).toContain("Good coverage");
  });

  it("AT-34: coverage badge always states independent sources and distinct communities counts", () => {
    for (const [n, c] of [[2, 1], [5, 2], [9, 3]] as const) {
      const cov = computeCoverage(n, c);
      expect(cov.badge_text).toContain(String(n));
      expect(cov.badge_text).toContain(String(c));
    }
  });
});

describe("Price Context (AT-35..AT-37)", () => {
  it("AT-35: observed 80 vs list 100 -> below_list with observed_at and non-commission note", () => {
    const pc = buildPriceContext(
      {
        url: "https://shop.example.com/dp/B08WAVELITE?tag=stripme-20",
        observed_price: 80,
        list_price: 100,
        list_price_kind: "msrp",
        currency: "USD",
        observed_at: "2026-12-25T16:00:00.000Z"
      },
      AS_OF.toISOString()
    );
    expect(pc.status).toBe("available");
    expect(pc.position).toBe("below_list");
    expect(pc.observed_price).toBe(80);
    expect(pc.list_price).toBe(100);
    expect(pc.observed_at).toBe("2026-12-25T16:00:00.000Z");
    expect(pc.observed_price_source_url).toBe("https://shop.example.com/dp/B08WAVELITE");
    expect(pc.note).toBe("Prices shown for context only. No commission links.");
  });

  it("AT-36: 110 vs 100 -> above_list; 97 vs 100 -> near_list", () => {
    expect(computePricePosition(110, 100)).toBe("above_list");
    expect(computePricePosition(97, 100)).toBe("near_list");
  });

  it("AT-37: missing price -> status unavailable, null prices, never estimated", () => {
    const pc = buildPriceContext(null, AS_OF.toISOString());
    expect(pc.status).toBe("unavailable");
    expect(pc.observed_price).toBeNull();
    expect(pc.list_price).toBeNull();
    expect(pc.position).toBe("unknown");
  });
});
