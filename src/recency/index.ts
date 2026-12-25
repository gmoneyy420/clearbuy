import type { RawSource } from "../types.js";

export interface RecencyResult {
  published_at: string | null;
  date_precision: "day" | "month" | "unknown";
  in_window: boolean;
  reason: "OUT_OF_WINDOW" | "UNDATED" | null;
}

/**
 * Subtracts exactly 12 calendar months from asOf in UTC.
 * Example: 2026-12-25T12:00:00.000Z -> 2025-12-25T00:00:00.000Z (boundary inclusive on date).
 */
export function subtractTwelveCalendarMonths(asOf: Date): Date {
  const year = asOf.getUTCFullYear() - 1;
  const month = asOf.getUTCMonth();
  const day = asOf.getUTCDate();
  // Handle Feb 29 -> Feb 28 in non-leap year
  const maxDayInTargetMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDayInTargetMonth);
  return new Date(Date.UTC(year, month, clampedDay, 0, 0, 0, 0));
}

function toUtcDateStart(iso: string): Date | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
}

/**
 * Converts relative dates like "3 years ago" or "4 months ago" using asOf.
 * Per SPEC §7.3: if conversion could fall on either side of the 12-month boundary
 * (e.g., "1 year ago" or "12 months ago"), treat as undated.
 */
function resolveRelativeDate(
  relative: string,
  asOf: Date
): { published_at: string | null; date_precision: "month" | "unknown" } {
  const lower = relative.trim().toLowerCase();
  const yearMatch = /^(\d+)\s+years?\s+ago$/.exec(lower);
  if (yearMatch?.[1]) {
    const years = Number(yearMatch[1]);
    if (years === 1) {
      // Ambiguous around the 12-month boundary
      return { published_at: null, date_precision: "unknown" };
    }
    const approx = new Date(Date.UTC(asOf.getUTCFullYear() - years, asOf.getUTCMonth(), 1));
    return { published_at: approx.toISOString(), date_precision: "month" };
  }

  const monthMatch = /^(\d+)\s+months?\s+ago$/.exec(lower);
  if (monthMatch?.[1]) {
    const months = Number(monthMatch[1]);
    if (months === 12) {
      // Could fall on either side of the 12-month boundary
      return { published_at: null, date_precision: "unknown" };
    }
    const approx = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() - months, 1));
    return { published_at: approx.toISOString(), date_precision: "month" };
  }

  const weekMatch = /^(\d+)\s+weeks?\s+ago$/.exec(lower);
  if (weekMatch?.[1]) {
    const weeks = Number(weekMatch[1]);
    const approx = new Date(asOf.getTime() - weeks * 7 * 24 * 60 * 60 * 1000);
    return { published_at: approx.toISOString(), date_precision: "month" };
  }

  const dayMatch = /^(\d+)\s+days?\s+ago$/.exec(lower);
  if (dayMatch?.[1]) {
    const days = Number(dayMatch[1]);
    const approx = new Date(asOf.getTime() - days * 24 * 60 * 60 * 1000);
    return { published_at: approx.toISOString(), date_precision: "month" };
  }

  return { published_at: null, date_precision: "unknown" };
}

export function evaluateRecency(
  source: Pick<RawSource, "published_at" | "relative_date" | "date_precision">,
  asOf: Date
): RecencyResult {
  let publishedAt: string | null = source.published_at;
  let precision: "day" | "month" | "unknown" = source.date_precision ?? (publishedAt ? "day" : "unknown");

  if (!publishedAt && source.relative_date) {
    const resolved = resolveRelativeDate(source.relative_date, asOf);
    publishedAt = resolved.published_at;
    precision = resolved.date_precision;
  }

  if (!publishedAt) {
    return {
      published_at: null,
      date_precision: "unknown",
      in_window: false,
      reason: "UNDATED"
    };
  }

  const pubDay = toUtcDateStart(publishedAt);
  if (!pubDay) {
    return {
      published_at: null,
      date_precision: "unknown",
      in_window: false,
      reason: "UNDATED"
    };
  }

  const windowStart = subtractTwelveCalendarMonths(asOf);
  const windowEnd = new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate(), 23, 59, 59, 999)
  );

  if (pubDay.getTime() < windowStart.getTime() || pubDay.getTime() > windowEnd.getTime()) {
    return {
      published_at: publishedAt,
      date_precision: precision,
      in_window: false,
      reason: "OUT_OF_WINDOW"
    };
  }

  return {
    published_at: publishedAt,
    date_precision: precision,
    in_window: true,
    reason: null
  };
}
