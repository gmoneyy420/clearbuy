import { z } from "zod";

export const DataModeSchema = z.enum(["fixture", "live"]);
export type DataMode = z.infer<typeof DataModeSchema>;

export const VerdictRequestSchema = z.object({
  query: z.string().transform((s) => s.trim()).refine((s) => s.length >= 1 && s.length <= 2048, {
    message: "Query must be between 1 and 2048 characters."
  }),
  variant_hint: z.string().max(100).optional().transform((s) => (s ? s.trim() : undefined)),
  mode: DataModeSchema.optional()
});
export type VerdictRequest = z.infer<typeof VerdictRequestSchema>;

export const ErrorCodeSchema = z.enum([
  "INVALID_INPUT",
  "UNSUPPORTED_URL",
  "MODE_DISABLED",
  "PRODUCT_NOT_IDENTIFIED",
  "RATE_LIMITED",
  "ALL_SOURCES_UNAVAILABLE",
  "TIMEOUT",
  "INTERNAL"
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const SponsorRuleIdSchema = z.enum([
  "SP-01",
  "SP-02",
  "SP-03",
  "SP-04",
  "SP-05",
  "SP-06"
]);
export type SponsorRuleId = z.infer<typeof SponsorRuleIdSchema>;

export const SponsorRuleHitSchema = z.object({
  rule_id: SponsorRuleIdSchema,
  reason: z.string(),
  matched_text: z.string()
});
export type SponsorRuleHit = z.infer<typeof SponsorRuleHitSchema>;

export const DispositionReasonSchema = z.enum([
  "OUT_OF_WINDOW",
  "UNDATED",
  "SIBLING_VARIANT",
  "DIFFERENT_PRODUCT",
  "SPONSORED",
  "VARIANT_UNCLEAR"
]);
export type DispositionReason = z.infer<typeof DispositionReasonSchema>;

export const CardSourceSchema = z.object({
  source_id: z.string(),
  platform: z.enum(["reddit", "youtube"]),
  url: z.string().url(),
  title: z.string(),
  published_at: z.string().nullable(),
  date_precision: z.enum(["day", "month", "unknown"]),
  community_or_channel: z.string().nullable(),
  variant_match: z.enum(["exact", "sibling_variant", "different_product", "unclear"]),
  sentiment: z.enum(["positive", "negative", "neutral", "mixed"]),
  sponsor: z.object({
    flagged: z.boolean(),
    rules: z.array(SponsorRuleHitSchema)
  }),
  disposition: z.enum(["counted", "shown_not_counted", "excluded"]),
  disposition_reasons: z.array(DispositionReasonSchema)
});
export type CardSource = z.infer<typeof CardSourceSchema>;

export const BulletSchema = z.object({
  text: z.string(),
  source_id: z.string()
});
export type Bullet = z.infer<typeof BulletSchema>;

export const CollectorStatusSchema = z.object({
  collector: z.enum(["reddit", "youtube", "retail_page"]),
  status: z.enum(["ok", "blocked", "timeout", "error", "not_configured"]),
  note: z.string().nullable()
});
export type CollectorStatus = z.infer<typeof CollectorStatusSchema>;

export const WarningCodeSchema = z.enum([
  "THIN_COVERAGE",
  "SOURCE_UNAVAILABLE",
  "PRICE_UNAVAILABLE",
  "VARIANT_AMBIGUOUS",
  "FIXTURE_DATA",
  "INTEGRITY_DROPPED"
]);
export type WarningCode = z.infer<typeof WarningCodeSchema>;

export const CardWarningSchema = z.object({
  code: WarningCodeSchema,
  message: z.string()
});
export type CardWarning = z.infer<typeof CardWarningSchema>;

export const BuyingVerdictCardSchema = z.object({
  schema_version: z.literal("1.0"),
  card_id: z.string(),
  generated_at: z.string(),
  as_of: z.string(),
  data_mode: DataModeSchema,
  input: z.object({
    raw_query: z.string(),
    input_type: z.enum(["url", "name"]),
    canonical_url: z.string().nullable(),
    removed_params: z.array(z.string())
  }),
  identity: z.object({
    brand: z.string().nullable(),
    model: z.string().nullable(),
    sku: z.string().nullable(),
    variant: z.object({
      name: z.string().nullable(),
      attributes: z.record(z.string(), z.string())
    }),
    retailer_product_id: z.string().nullable(),
    match_status: z.enum(["exact", "ambiguous", "mismatch", "unknown"]),
    match_notes: z.array(z.string()),
    variant_options: z.array(z.string())
  }),
  verdict: z.object({
    label: z.enum(["favorable", "mixed", "mostly_negative", "insufficient_coverage"]),
    summary: z.string(),
    counts: z.object({
      sources_collected: z.number().int().nonnegative(),
      in_window: z.number().int().nonnegative(),
      exact_variant_in_window: z.number().int().nonnegative(),
      independent_counted: z.number().int().nonnegative(),
      flagged_sponsored: z.number().int().nonnegative(),
      excluded_sibling_variant: z.number().int().nonnegative(),
      excluded_out_of_window: z.number().int().nonnegative(),
      excluded_undated: z.number().int().nonnegative(),
      positive: z.number().int().nonnegative(),
      negative: z.number().int().nonnegative(),
      neutral_or_mixed: z.number().int().nonnegative(),
      distinct_communities: z.number().int().nonnegative()
    })
  }),
  coverage: z.object({
    level: z.enum(["good", "limited", "thin"]),
    badge_text: z.string(),
    threshold_note: z.string()
  }),
  liked: z.array(BulletSchema),
  complaints: z.array(BulletSchema),
  sources: z.array(CardSourceSchema),
  price_context: z.object({
    status: z.enum(["available", "partial", "unavailable"]),
    currency: z.string().nullable(),
    observed_price: z.number().nullable(),
    observed_price_source_url: z.string().nullable(),
    observed_at: z.string().nullable(),
    list_price: z.number().nullable(),
    list_price_kind: z.enum(["msrp", "list"]).nullable(),
    list_price_source_url: z.string().nullable(),
    position: z.enum(["below_list", "near_list", "above_list", "unknown"]),
    note: z.literal("Prices shown for context only. No commission links.")
  }),
  source_status: z.array(CollectorStatusSchema),
  warnings: z.array(CardWarningSchema),
  independence: z.object({
    affiliate_links: z.literal(0),
    tracking: z.literal("none")
  })
});
export type BuyingVerdictCard = z.infer<typeof BuyingVerdictCardSchema>;

export interface RawSource {
  source_id: string;
  platform: "reddit" | "youtube";
  url: string;
  title: string;
  text: string;
  published_at: string | null;
  relative_date?: string | null;
  date_precision?: "day" | "month" | "unknown";
  community_or_channel: string | null;
  paid_promotion?: boolean;
  is_brand_official?: boolean;
  sentiment_hint?: "positive" | "negative" | "neutral" | "mixed";
}

export interface RetailPageData {
  url: string;
  title?: string | null;
  brand?: string | null;
  model?: string | null;
  sku?: string | null;
  gtin?: string | null;
  variant_name?: string | null;
  attributes?: Record<string, string>;
  observed_price?: number | null;
  currency?: string | null;
  observed_at?: string | null;
  list_price?: number | null;
  list_price_kind?: "msrp" | "list" | null;
  list_price_source_url?: string | null;
}

export interface ProductIdentity {
  brand: string | null;
  model: string | null;
  sku: string | null;
  variant: {
    name: string | null;
    attributes: Record<string, string>;
  };
  retailer_product_id: string | null;
  match_status: "exact" | "ambiguous" | "mismatch" | "unknown";
  match_notes: string[];
  variant_options: string[];
}
