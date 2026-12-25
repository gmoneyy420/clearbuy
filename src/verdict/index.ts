import type {
  Bullet,
  BuyingVerdictCard,
  CardSource,
  ProductIdentity,
  RawSource
} from "../types.js";

const POSITIVE_WORDS = [
  "great",
  "love",
  "excellent",
  "solid",
  "reliable",
  "comfortable",
  "impressed",
  "worth",
  "good",
  "amazing",
  "clean",
  "quiet",
  "fast",
  "crisp",
  "clear",
  "durable",
  "recommend",
  "happy",
  "smooth",
  "best",
  "strong",
  "sturdy"
];

const NEGATIVE_WORDS = [
  "bad",
  "terrible",
  "broke",
  "broken",
  "failed",
  "failure",
  "stopped",
  "disappointing",
  "worst",
  "poor",
  "weak",
  "noisy",
  "loud",
  "leaks",
  "leaking",
  "crack",
  "cracked",
  "uncomfortable",
  "overpriced",
  "return",
  "returned",
  "regret",
  "issue",
  "issues",
  "problem",
  "problems",
  "disconnects",
  "drops",
  "flimsy",
  "drain",
  "drains",
  "static",
  "buzzing"
];

export function classifySentiment(
  source: Pick<RawSource, "title" | "text" | "sentiment_hint">
): "positive" | "negative" | "neutral" | "mixed" {
  if (source.sentiment_hint) {
    return source.sentiment_hint;
  }
  const lower = `${source.title} ${source.text}`.toLowerCase();
  const words = lower.match(/[a-z]+/g) ?? [];
  let pos = 0;
  let neg = 0;
  for (const w of words) {
    if (POSITIVE_WORDS.includes(w)) pos++;
    if (NEGATIVE_WORDS.includes(w)) neg++;
  }
  if (pos === 0 && neg === 0) return "neutral";
  if (pos > 0 && neg > 0 && Math.min(pos, neg) / Math.max(pos, neg) >= 0.5) {
    return "mixed";
  }
  return pos >= neg ? "positive" : "negative";
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 15);
}

/**
 * Extracts up to 3 liked and 3 complaint bullets from counted sources.
 * Every bullet text is an exact substring of the source's collected text (AT-21).
 */
export function extractGroundedBullets(
  countedSources: CardSource[],
  rawById: Map<string, RawSource>
): { liked: Bullet[]; complaints: Bullet[] } {
  const liked: Bullet[] = [];
  const complaints: Bullet[] = [];
  const usedLikedSources = new Set<string>();
  const usedComplaintSources = new Set<string>();

  for (const src of countedSources) {
    const raw = rawById.get(src.source_id);
    if (!raw) continue;
    const sentences = splitSentences(raw.text);
    if (sentences.length === 0) continue;

    if (liked.length < 3 && !usedLikedSources.has(src.source_id)) {
      let bestPos: { sentence: string; score: number } | null = null;
      for (const s of sentences) {
        const lower = s.toLowerCase();
        const words = lower.match(/[a-z]+/g) ?? [];
        const posScore = words.filter((w) => POSITIVE_WORDS.includes(w)).length;
        const negScore = words.filter((w) => NEGATIVE_WORDS.includes(w)).length;
        if (posScore > negScore && (!bestPos || posScore > bestPos.score)) {
          bestPos = { sentence: s, score: posScore };
        }
      }
      if (bestPos) {
        liked.push({ text: bestPos.sentence, source_id: src.source_id });
        usedLikedSources.add(src.source_id);
      } else if (src.sentiment === "positive" && sentences[0]) {
        liked.push({ text: sentences[0], source_id: src.source_id });
        usedLikedSources.add(src.source_id);
      }
    }

    if (complaints.length < 3 && !usedComplaintSources.has(src.source_id)) {
      let bestNeg: { sentence: string; score: number } | null = null;
      for (const s of sentences) {
        const lower = s.toLowerCase();
        const words = lower.match(/[a-z]+/g) ?? [];
        const posScore = words.filter((w) => POSITIVE_WORDS.includes(w)).length;
        const negScore = words.filter((w) => NEGATIVE_WORDS.includes(w)).length;
        if (negScore > 0 && negScore >= posScore && (!bestNeg || negScore > bestNeg.score)) {
          bestNeg = { sentence: s, score: negScore };
        }
      }
      if (bestNeg) {
        complaints.push({ text: bestNeg.sentence, source_id: src.source_id });
        usedComplaintSources.add(src.source_id);
      } else if (src.sentiment === "negative" && sentences[0]) {
        complaints.push({ text: sentences[0], source_id: src.source_id });
        usedComplaintSources.add(src.source_id);
      }
    }
  }

  return { liked, complaints };
}

export function computeCoverage(
  independentCounted: number,
  distinctCommunities: number
): BuyingVerdictCard["coverage"] {
  const countPhrase = `${independentCounted} independent ${independentCounted === 1 ? "source" : "sources"} from the last 12 months across ${distinctCommunities} ${distinctCommunities === 1 ? "community" : "communities"}`;

  if (independentCounted >= 8 && distinctCommunities >= 2) {
    return {
      level: "good",
      badge_text: `Good coverage — ${countPhrase}.`,
      threshold_note: "Good coverage requires at least 8 independent sources across at least 2 communities."
    };
  }
  if (independentCounted >= 4 && distinctCommunities >= 2) {
    return {
      level: "limited",
      badge_text: `Limited coverage — ${countPhrase}.`,
      threshold_note: "Limited coverage applies to 4–7 independent sources across at least 2 communities."
    };
  }
  return {
    level: "thin",
    badge_text: `Thin coverage — treat this as a hint, not a verdict (${countPhrase}).`,
    threshold_note: "Thin coverage applies when fewer than 4 independent sources or fewer than 2 distinct communities are counted."
  };
}

export function synthesizeVerdict(params: {
  identity: ProductIdentity;
  sources: CardSource[];
  pricePosition: BuyingVerdictCard["price_context"]["position"];
}): {
  verdict: BuyingVerdictCard["verdict"];
  coverage: BuyingVerdictCard["coverage"];
} {
  const { identity, sources, pricePosition } = params;

  const sourcesCollected = sources.length;
  const inWindow = sources.filter(
    (s) => !s.disposition_reasons.includes("OUT_OF_WINDOW") && !s.disposition_reasons.includes("UNDATED")
  ).length;
  const exactVariantInWindow = sources.filter(
    (s) =>
      s.variant_match === "exact" &&
      !s.disposition_reasons.includes("OUT_OF_WINDOW") &&
      !s.disposition_reasons.includes("UNDATED")
  ).length;

  const counted = sources.filter((s) => s.disposition === "counted");
  const independentCounted = counted.length;
  const flaggedSponsored = sources.filter((s) => s.sponsor.flagged).length;
  const excludedSiblingVariant = sources.filter((s) =>
    s.disposition_reasons.includes("SIBLING_VARIANT")
  ).length;
  const excludedOutOfWindow = sources.filter((s) =>
    s.disposition_reasons.includes("OUT_OF_WINDOW")
  ).length;
  const excludedUndated = sources.filter((s) =>
    s.disposition_reasons.includes("UNDATED")
  ).length;

  // Sentiment counts use ONLY counted sources (AT-29)
  const positive = counted.filter((s) => s.sentiment === "positive").length;
  const negative = counted.filter((s) => s.sentiment === "negative").length;
  const neutralOrMixed = counted.filter(
    (s) => s.sentiment === "neutral" || s.sentiment === "mixed"
  ).length;

  const distinctCommunities = new Set(
    counted
      .map((s) => (s.community_or_channel ?? "").trim().toLowerCase())
      .filter((c) => c.length > 0)
  ).size;

  const coverage = computeCoverage(independentCounted, distinctCommunities);

  let label: BuyingVerdictCard["verdict"]["label"];
  let summary: string;

  if (identity.match_status === "mismatch") {
    label = "insufficient_coverage";
    summary = `Variant mismatch detected between the page and your version hint, so no verdict was issued (${independentCounted} independent sources collected).`;
  } else if (coverage.level === "thin") {
    label = "insufficient_coverage";
    summary = `Only ${independentCounted} independent ${independentCounted === 1 ? "source" : "sources"} across ${distinctCommunities} ${distinctCommunities === 1 ? "community" : "communities"} matched in the last 12 months, which is below the threshold for a verdict.`;
  } else {
    const nonNeutral = positive + negative;
    if (nonNeutral > 0 && positive / nonNeutral >= 0.6 && negative / independentCounted <= 0.25) {
      label = "favorable";
      summary = `Across ${independentCounted} independent recent sources in ${distinctCommunities} communities, ${positive} were positive, ${negative} negative, and ${neutralOrMixed} neutral or mixed.`;
      if (pricePosition === "above_list") {
        summary += " Note: this looks favorable, but the observed price is above list price.";
      }
    } else if (nonNeutral > 0 && negative / nonNeutral >= 0.5) {
      label = "mostly_negative";
      summary = `Across ${independentCounted} independent recent sources in ${distinctCommunities} communities, ${negative} were negative, ${positive} positive, and ${neutralOrMixed} neutral or mixed.`;
    } else {
      label = "mixed";
      summary = `Opinions are split across ${independentCounted} independent recent sources in ${distinctCommunities} communities: ${positive} positive, ${negative} negative, and ${neutralOrMixed} neutral or mixed.`;
    }
  }

  return {
    verdict: {
      label,
      summary,
      counts: {
        sources_collected: sourcesCollected,
        in_window: inWindow,
        exact_variant_in_window: exactVariantInWindow,
        independent_counted: independentCounted,
        flagged_sponsored: flaggedSponsored,
        excluded_sibling_variant: excludedSiblingVariant,
        excluded_out_of_window: excludedOutOfWindow,
        excluded_undated: excludedUndated,
        positive,
        negative,
        neutral_or_mixed: neutralOrMixed,
        distinct_communities: distinctCommunities
      }
    },
    coverage
  };
}
