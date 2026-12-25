import { urlContainsAffiliateParams } from "../canonicalize/index.js";
import type { ProductIdentity, RawSource, SponsorRuleHit } from "../types.js";

export interface SponsorEvaluation {
  flagged: boolean;
  rules: SponsorRuleHit[];
  action: "none" | "exclude" | "shown_not_counted";
}

const SP01_PATTERNS: RegExp[] = [
  /(?:^|\s)(#ad)(?=\b|\s|$|[.,!?;:])/i,
  /(?:^|\s)(#sponsored)(?=\b|\s|$|[.,!?;:])/i,
  /(?:^|\s)(#partner)(?=\b|\s|$|[.,!?;:])/i,
  /(?:^|\s)(#paidpartnership)(?=\b|\s|$|[.,!?;:])/i,
  /(?:^|\s)(#gifted)(?=\b|\s|$|[.,!?;:])/i,
  /\b(paid partnership)\b/i,
  /\b(sponsored by\s+[a-z0-9][a-z0-9\s&-]{0,30})/i,
  /\b(includes paid promotion)\b/i
];

const SP03_PATTERNS: RegExp[] = [
  /\b(sent\s+(?:me\s+)?(?:this\s+)?(?:for\s+)?free\b[^.!?\n]{0,40})/i,
  /\b(sent\s+(?:free|at no cost)\s+by\s+[^.!?\n]{1,40})/i,
  /\b(provided\s+by\s+the\s+brand[^.!?\n]{0,40})/i,
  /\b(gifted\s+by\s+[^.!?\n]{1,40})/i,
  /\b(free\s+(?:review\s+)?(?:unit|sample)\s+(?:from|provided|sent)[^.!?\n]{0,40})/i,
  /\b(brand\s+sent\s+(?:me|us)\s+(?:this|a|one)[^.!?\n]{0,40})/i,
  /\b(received\s+(?:this\s+)?(?:for\s+)?free\s+(?:from|for\s+review)[^.!?\n]{0,40})/i
];

const SP05_PATTERNS: RegExp[] = [
  /\b((?:use|apply|enter)\s+(?:my\s+)?(?:code|promo\s+code|discount\s+code)\s+[A-Z0-9_-]{3,20}(?:\s+for\s+\d+%\s+off)?)/i,
  /\b((?:my|creator)\s+(?:discount|promo)\s+code[:\s]+[A-Z0-9_-]{3,20})/i
];

const URL_IN_TEXT_RE = /https?:\/\/[^\s<>)"']+/gi;

export function evaluateSponsorFlags(
  source: RawSource,
  identity: ProductIdentity
): SponsorEvaluation {
  const rules: SponsorRuleHit[] = [];
  const combined = `${source.title}\n${source.text}`;

  // SP-01: Disclosure tag
  for (const re of SP01_PATTERNS) {
    const match = re.exec(combined);
    if (match?.[1]) {
      const snippet = match[1].trim();
      rules.push({
        rule_id: "SP-01",
        reason: `Disclosure tag found: '${snippet}'`,
        matched_text: snippet
      });
      break;
    }
  }

  // SP-02: Affiliate link present in text/description
  const urls = combined.match(URL_IN_TEXT_RE) ?? [];
  for (const foundUrl of urls) {
    const cleanedUrl = foundUrl.replace(/[.,!?;:]+$/, "");
    const affiliateHit = urlContainsAffiliateParams(cleanedUrl);
    if (affiliateHit) {
      rules.push({
        rule_id: "SP-02",
        reason: `Affiliate link or redirect host found: '${affiliateHit}'`,
        matched_text: cleanedUrl
      });
      break;
    }
  }

  // SP-03: Free product / gifted
  for (const re of SP03_PATTERNS) {
    const match = re.exec(combined);
    if (match?.[1]) {
      const snippet = match[1].trim();
      rules.push({
        rule_id: "SP-03",
        reason: `Free or gifted review product stated: '${snippet}'`,
        matched_text: snippet
      });
      break;
    }
  }

  // SP-04: Platform paid-promotion marker
  if (source.paid_promotion === true) {
    rules.push({
      rule_id: "SP-04",
      reason: "Platform paid-promotion marker present in source metadata",
      matched_text: "paid_promotion: true"
    });
  }

  // SP-05: Creator discount code
  for (const re of SP05_PATTERNS) {
    const match = re.exec(combined);
    if (match?.[1]) {
      const snippet = match[1].trim();
      rules.push({
        rule_id: "SP-05",
        reason: `Creator discount code offered: '${snippet}'`,
        matched_text: snippet
      });
      break;
    }
  }

  // SP-06: Brand-owned source
  const channel = source.community_or_channel ?? "";
  const brandLower = identity.brand?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  const channelNorm = channel.toLowerCase().replace(/[^a-z0-9]/g, "");
  const isOfficialByName =
    brandLower.length >= 3 &&
    channelNorm.includes(brandLower) &&
    /(official|store|brand|hq)$/i.test(channel.trim());

  if (source.is_brand_official === true || isOfficialByName) {
    rules.push({
      rule_id: "SP-06",
      reason: `Brand-owned channel or official account: '${channel || identity.brand || "official"}'`,
      matched_text: channel || identity.brand || "brand_official"
    });
  }

  const flagged = rules.length > 0;
  const hasExcludeRule = rules.some((r) =>
    ["SP-01", "SP-02", "SP-03", "SP-04"].includes(r.rule_id)
  );
  const action: SponsorEvaluation["action"] = !flagged
    ? "none"
    : hasExcludeRule
      ? "exclude"
      : "shown_not_counted";

  return { flagged, rules, action };
}
