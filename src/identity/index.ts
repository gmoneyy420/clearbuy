import { AppError } from "../http/errors.js";
import type { CanonicalizeInputResult } from "../canonicalize/index.js";
import type { ProductIdentity, RetailPageData } from "../types.js";
import { extractVariantTokens, hasVariantConflict } from "../variant/index.js";

const GENERIC_NON_PRODUCT_WORDS = new Set([
  "hello",
  "hi",
  "test",
  "asdf",
  "qwerty",
  "help",
  "product",
  "item",
  "thing",
  "stuff",
  "buy",
  "best",
  "cheap",
  "good",
  "review",
  "reviews",
  "???",
  "none",
  "null",
  "undefined",
  "unknown"
]);

function parseNameToBrandModelVariant(text: string): {
  brand: string | null;
  model: string | null;
  variantName: string | null;
  attributes: Record<string, string>;
} {
  const cleaned = text
    .replace(/[|•–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return { brand: null, model: null, variantName: null, attributes: {} };
  }

  const words = cleaned.split(" ").filter(Boolean);
  if (words.length === 0) {
    return { brand: null, model: null, variantName: null, attributes: {} };
  }

  const tokens = extractVariantTokens(cleaned);
  const attributes: Record<string, string> = {};
  if (tokens.colors[0]) attributes.color = tokens.colors[0];
  if (tokens.capacities[0]) attributes.capacity = tokens.capacities[0];

  const brand = words.length >= 2 ? (words[0] ?? null) : null;
  const modelWords = words.length >= 2 ? words.slice(1) : words;
  const model = modelWords.join(" ").trim() || null;

  const variantParts: string[] = [];
  if (tokens.tiers.length > 0) {
    variantParts.push(...tokens.tiers.map((t) => t.charAt(0).toUpperCase() + t.slice(1)));
  }
  if (tokens.capacities.length > 0) {
    variantParts.push(...tokens.capacities);
  }
  if (tokens.colors.length > 0) {
    variantParts.push(...tokens.colors.map((c) => c.charAt(0).toUpperCase() + c.slice(1)));
  }

  return {
    brand,
    model,
    variantName: variantParts.length > 0 ? variantParts.join(" ") : null,
    attributes
  };
}

export function isUsableProductText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 3) return false;
  const alphaNum = trimmed.replace(/[^a-zA-Z0-9]/g, "");
  if (alphaNum.length < 3) return false;
  // Reject pure punctuation or single generic word
  const words = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 1 && GENERIC_NON_PRODUCT_WORDS.has(words[0] ?? "")) {
    return false;
  }
  if (words.every((w) => GENERIC_NON_PRODUCT_WORDS.has(w))) {
    return false;
  }
  return true;
}

export function resolveProductIdentity(
  canonical: CanonicalizeInputResult,
  retailPage: RetailPageData | null,
  variantHint?: string
): ProductIdentity {
  const matchNotes: string[] = [];

  let brand: string | null = retailPage?.brand ?? null;
  let model: string | null = retailPage?.model ?? null;
  const sku: string | null = retailPage?.sku ?? null;
  let variantName: string | null = retailPage?.variant_name ?? null;
  const attributes: Record<string, string> = { ...(retailPage?.attributes ?? {}) };
  const retailerProductId: string | null = canonical.retailer_product_id;

  // Fallback chain per SPEC §7.2:
  // 1. Structured data (already applied above)
  // 2. Page title
  if ((!brand || !model) && retailPage?.title && isUsableProductText(retailPage.title)) {
    const parsed = parseNameToBrandModelVariant(retailPage.title);
    if (!brand) brand = parsed.brand;
    if (!model) model = parsed.model;
    if (!variantName) variantName = parsed.variantName;
    for (const [k, v] of Object.entries(parsed.attributes)) {
      if (!attributes[k]) attributes[k] = v;
    }
    matchNotes.push("Product details inferred from page title.");
  }

  // 3. URL slug / product ID
  if ((!brand && !model) && canonical.input_type === "url") {
    if (canonical.slug_text && isUsableProductText(canonical.slug_text)) {
      const parsed = parseNameToBrandModelVariant(canonical.slug_text);
      brand = parsed.brand;
      model = parsed.model;
      if (!variantName) variantName = parsed.variantName;
      matchNotes.push("Product identity fell back to URL slug because page data was unavailable.");
    } else if (retailerProductId) {
      model = retailerProductId;
      matchNotes.push("Product identity fell back to URL product ID because page data was unavailable.");
    }
  }

  // 4. Typed product name
  if (canonical.input_type === "name") {
    if (!isUsableProductText(canonical.raw_query)) {
      throw new AppError(
        422,
        "PRODUCT_NOT_IDENTIFIED",
        "Could not identify a product from that input. Try entering a brand and model name, or paste a product URL.",
        false
      );
    }
    const parsed = parseNameToBrandModelVariant(canonical.raw_query);
    if (!brand) brand = parsed.brand;
    if (!model) model = parsed.model;
    if (!variantName) variantName = parsed.variantName;
    for (const [k, v] of Object.entries(parsed.attributes)) {
      if (!attributes[k]) attributes[k] = v;
    }
  }

  if (!brand && !model && !retailerProductId) {
    throw new AppError(
      422,
      "PRODUCT_NOT_IDENTIFIED",
      "Could not identify a product brand, model, or SKU from this link or query.",
      false
    );
  }

  // Check variant_hint conflict (AT-15)
  let matchStatus: ProductIdentity["match_status"] = "exact";
  if (variantHint) {
    const pageVariantCombined = [model ?? "", variantName ?? ""].join(" ").trim();
    if (retailPage && pageVariantCombined && hasVariantConflict(pageVariantCombined, variantHint)) {
      matchStatus = "mismatch";
      matchNotes.push(
        `Page identifies "${variantName ?? model ?? "unknown"}" while your version hint says "${variantHint}". Please confirm which version you are buying.`
      );
    } else if (!variantName) {
      variantName = variantHint;
      matchNotes.push(`Using your version hint: "${variantHint}".`);
    }
  }

  if (matchStatus === "exact" && matchNotes.length === 0) {
    matchNotes.push("Matched product identity.");
  }

  return {
    brand,
    model,
    sku,
    variant: {
      name: variantName,
      attributes
    },
    retailer_product_id: retailerProductId,
    match_status: matchStatus,
    match_notes: matchNotes,
    variant_options: []
  };
}
