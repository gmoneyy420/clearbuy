import { randomUUID } from "node:crypto";
import {
  isAffiliateRedirectHost,
  stripAffiliateAndTrackingParams,
  urlHasAnyDisallowedParamOrHost
} from "../canonicalize/index.js";
import type { CanonicalizeInputResult } from "../canonicalize/index.js";
import { evaluateRecency } from "../recency/index.js";
import { evaluateSponsorFlags } from "../sponsor/index.js";
import type {
  Bullet,
  BuyingVerdictCard,
  CardSource,
  CardWarning,
  CollectorStatus,
  DataMode,
  DispositionReason,
  ProductIdentity,
  RawSource,
  RetailPageData
} from "../types.js";
import {
  detectVariantOptionsFromSources,
  matchSourceVariant
} from "../variant/index.js";
import {
  classifySentiment,
  extractGroundedBullets,
  synthesizeVerdict
} from "../verdict/index.js";
import { buildPriceContext } from "../price/index.js";

export interface IntegrityCheckResult {
  sources: CardSource[];
  liked: Bullet[];
  complaints: Bullet[];
  droppedCount: number;
  warnings: CardWarning[];
}

/**
 * Post-assembly grounding & anti-fabrication integrity check (SPEC §7.4, AT-20..AT-22).
 * Drops any source whose URL does not match a collected URL (after canonicalization)
 * or uses an affiliate redirect host / disallowed param, and drops any bullet whose
 * source_id is missing or whose text is not a substring of that source's collected text.
 */
export function runIntegrityCheck(params: {
  sources: CardSource[];
  liked: Bullet[];
  complaints: Bullet[];
  collectedRawSources: RawSource[];
}): IntegrityCheckResult {
  const allowedUrls = new Set<string>();
  const rawTextById = new Map<string, string>();

  for (const raw of params.collectedRawSources) {
    rawTextById.set(raw.source_id, `${raw.title}\n${raw.text}`);
    try {
      const parsed = new URL(raw.url);
      if (!isAffiliateRedirectHost(parsed.hostname)) {
        allowedUrls.add(stripAffiliateAndTrackingParams(parsed.toString()).canonicalUrl);
      }
    } catch {
      // ignore invalid raw url
    }
  }

  let droppedCount = 0;
  const warnings: CardWarning[] = [];

  const validSources: CardSource[] = [];
  const validSourceIds = new Set<string>();

  for (const src of params.sources) {
    if (!allowedUrls.has(src.url) || urlHasAnyDisallowedParamOrHost(src.url)) {
      droppedCount++;
      continue;
    }
    validSources.push(src);
    validSourceIds.add(src.source_id);
  }

  const filterBullets = (bullets: Bullet[]): Bullet[] => {
    const out: Bullet[] = [];
    for (const b of bullets) {
      if (!validSourceIds.has(b.source_id)) {
        droppedCount++;
        continue;
      }
      const rawText = rawTextById.get(b.source_id);
      if (!rawText || !rawText.includes(b.text)) {
        droppedCount++;
        continue;
      }
      out.push(b);
    }
    return out;
  };

  const validLiked = filterBullets(params.liked);
  const validComplaints = filterBullets(params.complaints);

  if (droppedCount > 0) {
    warnings.push({
      code: "INTEGRITY_DROPPED",
      message: `Dropped ${droppedCount} ungrounded item(s) during link and quote verification.`
    });
  }

  return {
    sources: validSources,
    liked: validLiked,
    complaints: validComplaints,
    droppedCount,
    warnings
  };
}

export function assembleBuyingVerdictCard(params: {
  canonical: CanonicalizeInputResult;
  identity: ProductIdentity;
  rawSources: RawSource[];
  retailPage: RetailPageData | null;
  sourceStatus: CollectorStatus[];
  dataMode: DataMode;
  asOf: Date;
  generatedAt?: Date;
  cardId?: string;
  overrideBullets?: { liked: Bullet[]; complaints: Bullet[] };
}): BuyingVerdictCard {
  const {
    canonical,
    identity,
    rawSources,
    retailPage,
    sourceStatus,
    dataMode,
    asOf
  } = params;

  const warnings: CardWarning[] = [];

  if (dataMode === "fixture") {
    warnings.push({
      code: "FIXTURE_DATA",
      message: "Sample data mode is active. Results shown below come from recorded local fixtures."
    });
  }

  // Detect ambiguous variants when user did not specify a variant (AT-14)
  if (identity.match_status === "exact") {
    const detectedVariants = detectVariantOptionsFromSources(identity, rawSources);
    if (detectedVariants.length >= 2) {
      identity.match_status = "ambiguous";
      identity.variant_options = detectedVariants;
      identity.match_notes.push(
        `Multiple versions found (${detectedVariants.join(", ")}). Please confirm your exact version.`
      );
      warnings.push({
        code: "VARIANT_AMBIGUOUS",
        message: `Multiple variants appear in recent discussions (${detectedVariants.join(", ")}). Confirm your version for an exact match.`
      });
    }
  }

  const rawById = new Map<string, RawSource>();
  const evaluatedSources: CardSource[] = [];

  for (const raw of rawSources) {
    rawById.set(raw.source_id, raw);

    // Strip affiliate/tracking params from source URL; reject redirect hosts
    let cleanUrl: string;
    try {
      const parsed = new URL(raw.url);
      if (isAffiliateRedirectHost(parsed.hostname)) {
        // Never emit affiliate redirect hosts (SPEC §6.5, AT-10)
        continue;
      }
      cleanUrl = stripAffiliateAndTrackingParams(parsed.toString()).canonicalUrl;
    } catch {
      continue;
    }

    const recency = evaluateRecency(raw, asOf);
    const variantMatch = matchSourceVariant(identity, raw);
    const sponsor = evaluateSponsorFlags(raw, identity);
    const sentiment = classifySentiment(raw);

    const reasons: DispositionReason[] = [];
    if (recency.reason === "OUT_OF_WINDOW") reasons.push("OUT_OF_WINDOW");
    if (recency.reason === "UNDATED") reasons.push("UNDATED");
    if (variantMatch === "sibling_variant") reasons.push("SIBLING_VARIANT");
    if (variantMatch === "different_product") reasons.push("DIFFERENT_PRODUCT");
    if (variantMatch === "unclear") reasons.push("VARIANT_UNCLEAR");
    if (sponsor.flagged) reasons.push("SPONSORED");

    let disposition: CardSource["disposition"] = "counted";
    if (
      recency.reason === "OUT_OF_WINDOW" ||
      recency.reason === "UNDATED" ||
      variantMatch === "sibling_variant" ||
      variantMatch === "different_product" ||
      sponsor.action === "exclude"
    ) {
      disposition = "excluded";
    } else if (sponsor.action === "shown_not_counted" || variantMatch === "unclear") {
      disposition = "shown_not_counted";
    }

    evaluatedSources.push({
      source_id: raw.source_id,
      platform: raw.platform,
      url: cleanUrl,
      title: raw.title,
      published_at: recency.published_at,
      date_precision: recency.date_precision,
      community_or_channel: raw.community_or_channel,
      variant_match: variantMatch,
      sentiment,
      sponsor: {
        flagged: sponsor.flagged,
        rules: sponsor.rules
      },
      disposition,
      disposition_reasons: reasons
    });
  }

  // Sort sources newest first (counted sources first, then by published_at descending, undated last)
  evaluatedSources.sort((a, b) => {
    const aTime = a.published_at ? new Date(a.published_at).getTime() : -Infinity;
    const bTime = b.published_at ? new Date(b.published_at).getTime() : -Infinity;
    if (bTime !== aTime) return bTime - aTime;
    return a.source_id.localeCompare(b.source_id);
  });

  const priceContext = buildPriceContext(retailPage, asOf.toISOString());
  if (priceContext.status === "unavailable") {
    warnings.push({
      code: "PRICE_UNAVAILABLE",
      message: "No price found for this product."
    });
  }

  const countedSources = evaluatedSources.filter((s) => s.disposition === "counted");
  const initialBullets =
    params.overrideBullets ?? extractGroundedBullets(countedSources, rawById);

  const integrity = runIntegrityCheck({
    sources: evaluatedSources,
    liked: initialBullets.liked,
    complaints: initialBullets.complaints,
    collectedRawSources: rawSources
  });
  warnings.push(...integrity.warnings);

  const { verdict, coverage } = synthesizeVerdict({
    identity,
    sources: integrity.sources,
    pricePosition: priceContext.position
  });

  if (coverage.level === "thin") {
    warnings.push({
      code: "THIN_COVERAGE",
      message: coverage.badge_text
    });
  }

  const unavailableCollectors = sourceStatus.filter(
    (s) => s.collector !== "retail_page" && s.status !== "ok"
  );
  if (unavailableCollectors.length > 0) {
    warnings.push({
      code: "SOURCE_UNAVAILABLE",
      message: `Some opinion sources were unavailable: ${unavailableCollectors.map((c) => `${c.collector} (${c.status})`).join(", ")}.`
    });
  }

  return {
    schema_version: "1.0",
    card_id: params.cardId ?? randomUUID(),
    generated_at: (params.generatedAt ?? new Date()).toISOString(),
    as_of: asOf.toISOString(),
    data_mode: dataMode,
    input: {
      raw_query: canonical.raw_query,
      input_type: canonical.input_type,
      canonical_url: canonical.canonical_url,
      removed_params: canonical.removed_params
    },
    identity,
    verdict,
    coverage,
    liked: integrity.liked,
    complaints: integrity.complaints,
    sources: integrity.sources,
    price_context: priceContext,
    source_status: sourceStatus,
    warnings,
    independence: {
      affiliate_links: 0,
      tracking: "none"
    }
  };
}
