import ipaddr from "ipaddr.js";
import { parse as parseDomain } from "tldts";
import { AppError } from "../http/errors.js";

/**
 * Exact parameter names (lowercase) stripped per SPEC §6.5.
 * Note: "pid" is handled conditionally (removed only when accompanied by another affiliate param).
 * Note: "_encoding" is consistently kept per SPEC §6.5 (covered by unit tests).
 */
export const AFFILIATE_AND_TRACKING_EXACT = new Set<string>([
  "tag",
  "ascsubtag",
  "linkcode",
  "linkid",
  "camp",
  "creative",
  "creativeasin",
  "aff",
  "aff_id",
  "affid",
  "affiliate",
  "affiliate_id",
  "afsrc",
  "ref",
  "ref_",
  "referrer",
  "referral",
  "irclickid",
  "irgwc",
  "sharedid",
  "ranmid",
  "raneaid",
  "ransiteid",
  "clickid",
  "cjevent",
  "awc",
  "sscid",
  "subid",
  "sub_id",
  "partner",
  "partnerid",
  "spm",
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "ttclid",
  "igshid",
  "mc_cid",
  "mc_eid",
  "_ga",
  "yclid"
]);

export const AFFILIATE_ONLY_EXACT = new Set<string>([
  "tag",
  "ascsubtag",
  "linkcode",
  "linkid",
  "camp",
  "creative",
  "creativeasin",
  "aff",
  "aff_id",
  "affid",
  "affiliate",
  "affiliate_id",
  "afsrc",
  "referrer",
  "referral",
  "irclickid",
  "irgwc",
  "sharedid",
  "ranmid",
  "raneaid",
  "ransiteid",
  "clickid",
  "cjevent",
  "awc",
  "sscid",
  "subid",
  "sub_id",
  "partner",
  "partnerid"
]);

export const AFFILIATE_AND_TRACKING_PREFIXES = ["utm_", "ref_", "pf_rd_", "pd_rd_"] as const;

export const AFFILIATE_REDIRECT_HOSTS = new Set<string>([
  "amzn.to",
  "geni.us",
  "go.skimresources.com",
  "skimresources.com",
  "howl.me",
  "rstyle.me",
  "shop-links.co",
  "tidd.ly",
  "awin1.com",
  "anrdoezrs.net",
  "tkqlhce.com",
  "jdoqocy.com",
  "dpbolvw.net",
  "kqzyfj.com",
  "click.linksynergy.com",
  "linksynergy.com",
  "goto.target.com",
  "fxo.co",
  "pntra.com",
  "pjtra.com",
  "gopjn.com",
  "pjatr.com",
  "pntrac.com",
  "pntrs.com",
  "avantlink.com",
  "shareasale.com",
  "sjv.io",
  "evyy.net",
  "pxf.io",
  "7eer.net",
  "ojrq.net",
  "prf.hn",
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "ow.ly",
  "buff.ly",
  "rb.gy"
]);

export interface CanonicalizeInputResult {
  raw_query: string;
  input_type: "url" | "name";
  canonical_url: string | null;
  removed_params: string[];
  retailer_product_id: string | null;
  slug_text: string | null;
}

const SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const DOMAIN_LIKE_RE =
  /^(?:www\.)?[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+\/(?:\S*)$/;

export function isLikelyUrl(input: string): boolean {
  const trimmed = input.trim();
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (SCHEME_RE.test(trimmed)) {
    const match = SCHEME_RE.exec(trimmed);
    const scheme = match?.[1]?.toLowerCase() ?? "";
    // Distinguish real schemes (javascript:, file:, data:, ftp:, etc.) from product names like "Model: Pro"
    if (
      ["javascript", "file", "data", "ftp", "ftps", "vbscript", "mailto", "tel", "blob", "about", "ws", "wss"].includes(
        scheme
      )
    ) {
      return true;
    }
    if (trimmed.includes("://")) return true;
  }
  if (!trimmed.includes(" ") && DOMAIN_LIKE_RE.test(trimmed)) {
    return true;
  }
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const cleaned = ip.replace(/^\[|\]$/g, "").split("%")[0] ?? ip;
  if (!ipaddr.isValid(cleaned)) return false;
  let parsed = ipaddr.parse(cleaned);
  if (parsed.kind() === "ipv6") {
    const v6 = parsed as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) {
      parsed = v6.toIPv4Address();
    }
  }
  const range = parsed.range();
  return range !== "unicast";
}

export function assertSafeHttpUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  const schemeMatch = SCHEME_RE.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1]?.toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      throw new AppError(
        400,
        "UNSUPPORTED_URL",
        "Only http and https product links are supported.",
        false
      );
    }
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new AppError(
      400,
      "UNSUPPORTED_URL",
      "The link could not be parsed as a valid web URL.",
      false
    );
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AppError(
      400,
      "UNSUPPORTED_URL",
      "Only http and https product links are supported.",
      false
    );
  }

  const host = url.hostname.toLowerCase();
  const unbracketed = host.replace(/^\[|\]$/g, "");

  if (
    unbracketed === "localhost" ||
    unbracketed.endsWith(".localhost") ||
    unbracketed.endsWith(".local") ||
    unbracketed.endsWith(".internal") ||
    unbracketed === "metadata.google.internal" ||
    unbracketed === "0.0.0.0" ||
    isBlockedIp(unbracketed)
  ) {
    throw new AppError(
      400,
      "UNSUPPORTED_URL",
      "Private, loopback, or local network addresses cannot be checked.",
      false
    );
  }

  // Reject single-label hostnames with no valid public suffix
  const parsedDomain = parseDomain(unbracketed);
  if (!parsedDomain.isIp && (!parsedDomain.domain || !parsedDomain.publicSuffix)) {
    throw new AppError(
      400,
      "UNSUPPORTED_URL",
      "The link host is not a valid public web domain.",
      false
    );
  }

  return url;
}

export function isAffiliateRedirectHost(urlOrHost: string): boolean {
  let hostname = urlOrHost.toLowerCase();
  try {
    hostname = new URL(urlOrHost).hostname.toLowerCase();
  } catch {
    // treat as raw hostname
  }
  const cleanHost = hostname.replace(/^www\./, "");
  if (AFFILIATE_REDIRECT_HOSTS.has(cleanHost)) return true;
  const parsed = parseDomain(cleanHost);
  if (parsed.domain && AFFILIATE_REDIRECT_HOSTS.has(parsed.domain.toLowerCase())) {
    return true;
  }
  return false;
}

export function isAffiliateOrTrackingParam(
  paramName: string,
  hasOtherAffiliateParam: boolean
): boolean {
  const lower = paramName.toLowerCase();
  if (lower === "pid") {
    return hasOtherAffiliateParam;
  }
  if (AFFILIATE_AND_TRACKING_EXACT.has(lower)) {
    return true;
  }
  return AFFILIATE_AND_TRACKING_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function stripAffiliateAndTrackingParams(rawUrl: string): {
  canonicalUrl: string;
  removedParams: string[];
} {
  const url = new URL(rawUrl);
  const removedParams: string[] = [];
  const removedSet = new Set<string>();

  // Remove Amazon-style /ref=... path suffix while keeping the product ID
  const originalPath = url.pathname;
  const cleanedPath = originalPath.replace(/\/ref=[^/?#]*/gi, "");
  if (cleanedPath !== originalPath) {
    url.pathname = cleanedPath || "/";
    if (!removedSet.has("ref")) {
      removedSet.add("ref");
      removedParams.push("ref");
    }
  }

  const entries = Array.from(url.searchParams.entries());
  const hasOtherAffiliate = entries.some(([k]) => {
    const lower = k.toLowerCase();
    return lower !== "pid" && AFFILIATE_ONLY_EXACT.has(lower);
  });

  const kept = new URLSearchParams();
  for (const [key, value] of entries) {
    if (isAffiliateOrTrackingParam(key, hasOtherAffiliate)) {
      if (!removedSet.has(key)) {
        removedSet.add(key);
        removedParams.push(key);
      }
    } else {
      kept.append(key, value);
    }
  }

  const searchStr = kept.toString();
  url.search = searchStr ? `?${searchStr}` : "";
  url.hash = "";

  return {
    canonicalUrl: url.toString(),
    removedParams
  };
}

export function urlContainsAffiliateParams(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (isAffiliateRedirectHost(url.hostname)) {
      return url.hostname;
    }
    const entries = Array.from(url.searchParams.entries());
    const hasOtherAffiliate = entries.some(([k]) => {
      const lower = k.toLowerCase();
      return lower !== "pid" && AFFILIATE_ONLY_EXACT.has(lower);
    });
    for (const [key] of entries) {
      const lower = key.toLowerCase();
      if (lower === "pid" && hasOtherAffiliate) return `${key}=`;
      if (AFFILIATE_ONLY_EXACT.has(lower)) return `${key}=`;
    }
    return null;
  } catch {
    return null;
  }
}

export function urlHasAnyDisallowedParamOrHost(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (isAffiliateRedirectHost(url.hostname)) return true;
    if (/\/ref=/i.test(url.pathname)) return true;
    const entries = Array.from(url.searchParams.entries());
    const hasOtherAffiliate = entries.some(([k]) => {
      const lower = k.toLowerCase();
      return lower !== "pid" && AFFILIATE_ONLY_EXACT.has(lower);
    });
    return entries.some(([k]) => isAffiliateOrTrackingParam(k, hasOtherAffiliate));
  } catch {
    return false;
  }
}

export function extractRetailerProductIdAndSlug(url: URL): {
  retailerProductId: string | null;
  slugText: string | null;
} {
  const path = url.pathname;
  // Amazon /dp/B0XXXXXXXX or /gp/product/B0XXXXXXXX
  const amazonMatch = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i.exec(path);
  if (amazonMatch?.[1]) {
    const beforeDp = path.split(/\/(?:dp|gp\/product)\//i)[0] ?? "";
    const slugSegment = beforeDp.split("/").filter(Boolean).pop() ?? null;
    return {
      retailerProductId: amazonMatch[1].toUpperCase(),
      slugText: slugSegment ? slugSegment.replace(/[-_]+/g, " ").trim() : null
    };
  }

  // Generic /p/<id>, /product/<slug>/<id>, /products/<slug>, /ip/<slug>/<id>
  const segments = path.split("/").filter(Boolean);
  let productId: string | null = null;
  let slug: string | null = null;

  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i] ?? "";
    if (!productId && (/^[A-Z0-9]{6,14}$/i.test(seg) || /^\d{5,14}$/.test(seg) || /^sku[-_]?[a-z0-9]+$/i.test(seg))) {
      productId = seg;
    } else if (!slug && seg.length > 2 && !["p", "dp", "gp", "product", "products", "ip", "item", "shop"].includes(seg.toLowerCase())) {
      slug = decodeURIComponent(seg).replace(/[-_]+/g, " ").trim();
    }
  }

  // Check variant/sku query params as fallback ID
  if (!productId) {
    for (const k of ["sku", "skuId", "variant", "variant_id", "item", "product_id"]) {
      const val = url.searchParams.get(k);
      if (val) {
        productId = val;
        break;
      }
    }
  }

  return { retailerProductId: productId, slugText: slug };
}

export function canonicalizeInput(rawQuery: string): CanonicalizeInputResult {
  const trimmed = rawQuery.trim();
  if (!isLikelyUrl(trimmed)) {
    return {
      raw_query: trimmed,
      input_type: "name",
      canonical_url: null,
      removed_params: [],
      retailer_product_id: null,
      slug_text: null
    };
  }

  const safeUrl = assertSafeHttpUrl(trimmed);
  if (isAffiliateRedirectHost(safeUrl.hostname)) {
    throw new AppError(
      400,
      "UNSUPPORTED_URL",
      "Shortened or affiliate redirect links are not supported. Paste the direct product page URL instead.",
      false
    );
  }

  const { canonicalUrl, removedParams } = stripAffiliateAndTrackingParams(safeUrl.toString());
  const canonicalObj = new URL(canonicalUrl);
  const { retailerProductId, slugText } = extractRetailerProductIdAndSlug(canonicalObj);

  return {
    raw_query: trimmed,
    input_type: "url",
    canonical_url: canonicalUrl,
    removed_params: removedParams,
    retailer_product_id: retailerProductId,
    slug_text: slugText
  };
}
