import type { ProductIdentity, RawSource } from "../types.js";

export const TIER_WORDS = [
  "lite",
  "pro",
  "max",
  "plus",
  "mini",
  "se",
  "ultra",
  "air",
  "fe",
  "neo",
  "core",
  "studio",
  "standard",
  "classic",
  "elite",
  "essential",
  "deluxe"
] as const;

const TIER_SET = new Set<string>(TIER_WORDS);

export interface VariantTokens {
  generations: string[];
  tiers: string[];
  capacities: string[];
  colors: string[];
  allVariantTokens: string[];
}

const COLOR_WORDS = new Set([
  "black",
  "white",
  "silver",
  "gray",
  "grey",
  "blue",
  "navy",
  "midnight",
  "starlight",
  "graphite",
  "gold",
  "rose",
  "red",
  "green",
  "sage",
  "purple",
  "pink",
  "cream",
  "sand",
  "titanium",
  "matte",
  "slate"
]);

export function extractVariantTokens(text: string): VariantTokens {
  const lower = text.toLowerCase();
  const words = lower.match(/[a-z0-9]+(?:\.[a-z0-9]+)?/g) ?? [];
  const tiers: string[] = [];
  const generations: string[] = [];
  const capacities: string[] = [];
  const colors: string[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i] ?? "";
    if (TIER_SET.has(w) && !tiers.includes(w)) {
      tiers.push(w);
    }
    if (/^(?:\d{1,3}(?:gb|tb|ml|oz|l|w|mm|inch|in|qt))$/.test(w) && !capacities.includes(w)) {
      capacities.push(w);
    }
    if (/^(?:gen\d+|v\d+|mk\d+|\d+(?:st|nd|rd|th))$/.test(w) && !generations.includes(w)) {
      generations.push(w);
    }
    // Standalone small generation/model numbers like "6" or "8" in "WaveBuds 8 Lite"
    if (/^\d{1,2}$/.test(w)) {
      const next = words[i + 1] ?? "";
      const prev = words[i - 1] ?? "";
      const isUnit = ["gb", "tb", "ml", "oz", "mm", "inch", "in", "qt", "hours", "hrs", "hr", "months", "days", "weeks", "years", "stars"].includes(next);
      const isPrice = prev === "$" || prev === "usd";
      if (!isUnit && !isPrice && !generations.includes(w)) {
        generations.push(w);
      }
    }
    if (COLOR_WORDS.has(w) && !colors.includes(w)) {
      colors.push(w);
    }
  }

  const allVariantTokens = Array.from(new Set([...generations, ...tiers, ...capacities]));
  return { generations, tiers, capacities, colors, allVariantTokens };
}

function normalizePhrase(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function extractFamilyRoot(identity: ProductIdentity): string[] {
  const parts: string[] = [];
  if (identity.brand) parts.push(identity.brand);
  if (identity.model) {
    // Strip generation numbers and tier words from model to get the product family root
    const modelWords = normalizePhrase(identity.model).split(" ").filter((w) => {
      if (!w) return false;
      if (TIER_SET.has(w)) return false;
      if (/^\d{1,2}$/.test(w)) return false;
      if (/^(?:gen\d+|v\d+|mk\d+)$/.test(w)) return false;
      return true;
    });
    parts.push(...modelWords);
  }
  return Array.from(
    new Set(
      parts
        .flatMap((p) => normalizePhrase(p).split(" "))
        .filter((w) => w.length >= 2)
    )
  );
}

/**
 * Classifies a collected source against the target product identity.
 * Regression anchor (AT-13): querying "<family> 8 Lite" must mark "<family> 6 Lite"
 * and "<family> 8 Pro" as sibling_variant (excluded), never exact.
 */
export function matchSourceVariant(
  identity: ProductIdentity,
  source: Pick<RawSource, "title" | "text">
): "exact" | "sibling_variant" | "different_product" | "unclear" {
  const haystack = normalizePhrase(`${source.title} ${source.text}`);
  const familyRoots = extractFamilyRoot(identity);

  if (familyRoots.length === 0) {
    return "unclear";
  }

  // Must match at least the core model root (or brand + model token)
  const modelCoreWords = identity.model
    ? normalizePhrase(identity.model)
        .split(" ")
        .filter((w) => w.length >= 2 && !TIER_SET.has(w) && !/^\d{1,2}$/.test(w))
    : [];

  const hasModelCore =
    modelCoreWords.length > 0
      ? modelCoreWords.every((w) => haystack.includes(w))
      : familyRoots.some((w) => haystack.includes(w));

  if (!hasModelCore) {
    // Check if brand is present at all
    const hasBrand = identity.brand ? haystack.includes(normalizePhrase(identity.brand)) : false;
    if (!hasBrand) {
      return "different_product";
    }
    return "different_product";
  }

  // Build target variant tokens from model + variant.name
  const targetText = [identity.model ?? "", identity.variant.name ?? ""].join(" ").trim();
  const targetTokens = extractVariantTokens(targetText);
  const sourceTokens = extractVariantTokens(`${source.title} ${source.text}`);

  const targetHasVariant =
    targetTokens.generations.length > 0 ||
    targetTokens.tiers.length > 0 ||
    targetTokens.capacities.length > 0;

  if (!targetHasVariant) {
    // Target has no variant specified (e.g. "WaveBuds" or "BrewMini"):
    // If source mentions a specific tier or generation when identity is ambiguous,
    // keep track of it; if identity is exact (no variants), it's exact.
    if (identity.match_status === "ambiguous") {
      if (sourceTokens.tiers.length > 0 || sourceTokens.generations.length > 0) {
        return "unclear";
      }
      return "exact";
    }
    return "exact";
  }

  // Check for conflicting generation numbers (e.g., target "8", source mentions "6" without "8" or is primarily about "6")
  if (targetTokens.generations.length > 0) {
    const targetGenSet = new Set(targetTokens.generations);
    const titleTokens = extractVariantTokens(source.title);

    // If title explicitly specifies a different generation (e.g. "WaveBuds 6 Lite"), it's a sibling variant
    const titleHasOtherGen = titleTokens.generations.some((g) => !targetGenSet.has(g));
    const titleHasTargetGen = titleTokens.generations.some((g) => targetGenSet.has(g));
    if (titleHasOtherGen && !titleHasTargetGen) {
      return "sibling_variant";
    }

    const sourceHasTargetGen = sourceTokens.generations.some((g) => targetGenSet.has(g));
    const sourceHasOtherGen = sourceTokens.generations.some((g) => !targetGenSet.has(g));
    if (!sourceHasTargetGen && sourceHasOtherGen) {
      return "sibling_variant";
    }
    if (!sourceHasTargetGen && !sourceHasOtherGen) {
      return "unclear";
    }
  }

  // Check for conflicting tier words (e.g., target "Lite", source is "Pro")
  if (targetTokens.tiers.length > 0) {
    const targetTierSet = new Set(targetTokens.tiers);
    const titleTokens = extractVariantTokens(source.title);

    const titleHasOtherTier = titleTokens.tiers.some((t) => !targetTierSet.has(t));
    const titleHasTargetTier = titleTokens.tiers.some((t) => targetTierSet.has(t));
    if (titleHasOtherTier && !titleHasTargetTier) {
      return "sibling_variant";
    }

    const sourceHasTargetTier = sourceTokens.tiers.some((t) => targetTierSet.has(t));
    const sourceHasOtherTier = sourceTokens.tiers.some((t) => !targetTierSet.has(t));
    if (!sourceHasTargetTier && sourceHasOtherTier) {
      return "sibling_variant";
    }
    if (!sourceHasTargetTier && !sourceHasOtherTier) {
      return "unclear";
    }
  } else {
    // Target has generation (e.g. "8") but NO tier; if source title is explicitly "8 Pro" or "8 Lite", it's a sibling variant
    const titleTokens = extractVariantTokens(source.title);
    if (titleTokens.tiers.length > 0) {
      return "sibling_variant";
    }
  }

  // Check capacities if target specifies capacity
  if (targetTokens.capacities.length > 0) {
    const targetCapSet = new Set(targetTokens.capacities);
    const sourceHasTargetCap = sourceTokens.capacities.some((c) => targetCapSet.has(c));
    const sourceHasOtherCap = sourceTokens.capacities.some((c) => !targetCapSet.has(c));
    if (!sourceHasTargetCap && sourceHasOtherCap) {
      return "sibling_variant";
    }
    if (!sourceHasTargetCap && !sourceHasOtherCap) {
      return "unclear";
    }
  }

  return "exact";
}

/**
 * Detects whether a variant_hint conflicts with the resolved page identity (AT-15).
 */
export function hasVariantConflict(pageVariantText: string, hintText: string): boolean {
  const pageTokens = extractVariantTokens(pageVariantText);
  const hintTokens = extractVariantTokens(hintText);

  if (pageTokens.tiers.length > 0 && hintTokens.tiers.length > 0) {
    const overlap = hintTokens.tiers.some((t) => pageTokens.tiers.includes(t));
    if (!overlap) return true;
  }
  if (pageTokens.generations.length > 0 && hintTokens.generations.length > 0) {
    const overlap = hintTokens.generations.some((g) => pageTokens.generations.includes(g));
    if (!overlap) return true;
  }
  if (pageTokens.capacities.length > 0 && hintTokens.capacities.length > 0) {
    const overlap = hintTokens.capacities.some((c) => pageTokens.capacities.includes(c));
    if (!overlap) return true;
  }
  return false;
}

/**
 * Scans collected sources when the user did not specify a variant to detect
 * multiple candidate variants (AT-14).
 */
export function detectVariantOptionsFromSources(
  identity: ProductIdentity,
  sources: RawSource[]
): string[] {
  const targetText = [identity.model ?? "", identity.variant.name ?? ""].join(" ").trim();
  const targetTokens = extractVariantTokens(targetText);
  if (targetTokens.tiers.length > 0) {
    return [];
  }

  const found = new Set<string>();
  const modelCore = identity.model ? normalizePhrase(identity.model) : "";
  for (const s of sources) {
    const titleLower = normalizePhrase(s.title);
    if (modelCore && !titleLower.includes(modelCore.split(" ")[0] ?? "")) {
      continue;
    }
    const tokens = extractVariantTokens(s.title);
    for (const t of tokens.tiers) {
      const label = t.charAt(0).toUpperCase() + t.slice(1);
      if (tokens.generations.length > 0) {
        found.add(`${tokens.generations[0]} ${label}`);
      } else {
        found.add(label);
      }
    }
  }
  return Array.from(found).sort();
}
