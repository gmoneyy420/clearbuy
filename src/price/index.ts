import {
  isAffiliateRedirectHost,
  stripAffiliateAndTrackingParams
} from "../canonicalize/index.js";
import type { BuyingVerdictCard, RetailPageData } from "../types.js";

export const PRICE_CONTEXT_NOTE =
  "Prices shown for context only. No commission links." as const;

export function computePricePosition(
  observedPrice: number | null,
  listPrice: number | null
): BuyingVerdictCard["price_context"]["position"] {
  if (
    observedPrice === null ||
    listPrice === null ||
    !Number.isFinite(observedPrice) ||
    !Number.isFinite(listPrice) ||
    listPrice <= 0
  ) {
    return "unknown";
  }
  if (observedPrice <= 0.9 * listPrice) {
    return "below_list";
  }
  if (observedPrice >= 1.05 * listPrice) {
    return "above_list";
  }
  return "near_list";
}

function cleanPriceUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (isAffiliateRedirectHost(parsed.hostname)) return null;
    return stripAffiliateAndTrackingParams(parsed.toString()).canonicalUrl;
  } catch {
    return null;
  }
}

export function buildPriceContext(
  retailPage: RetailPageData | null,
  fallbackObservedAt: string
): BuyingVerdictCard["price_context"] {
  const observed =
    typeof retailPage?.observed_price === "number" && Number.isFinite(retailPage.observed_price)
      ? retailPage.observed_price
      : null;
  const list =
    typeof retailPage?.list_price === "number" && Number.isFinite(retailPage.list_price)
      ? retailPage.list_price
      : null;

  if (observed === null && list === null) {
    return {
      status: "unavailable",
      currency: null,
      observed_price: null,
      observed_price_source_url: null,
      observed_at: null,
      list_price: null,
      list_price_kind: null,
      list_price_source_url: null,
      position: "unknown",
      note: PRICE_CONTEXT_NOTE
    };
  }

  const status: BuyingVerdictCard["price_context"]["status"] =
    observed !== null && list !== null ? "available" : "partial";

  const observedUrl = observed !== null ? cleanPriceUrl(retailPage?.url) : null;
  const listUrl =
    list !== null ? cleanPriceUrl(retailPage?.list_price_source_url ?? retailPage?.url) : null;

  return {
    status,
    currency: retailPage?.currency ?? "USD",
    observed_price: observed,
    observed_price_source_url: observedUrl,
    observed_at: observed !== null ? (retailPage?.observed_at ?? fallbackObservedAt) : null,
    list_price: list,
    list_price_kind: list !== null ? (retailPage?.list_price_kind ?? "list") : null,
    list_price_source_url: listUrl,
    position: computePricePosition(observed, list),
    note: PRICE_CONTEXT_NOTE
  };
}
