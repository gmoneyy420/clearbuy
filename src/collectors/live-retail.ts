import { lookup } from "node:dns/promises";
import * as cheerio from "cheerio";
import { assertSafeHttpUrl, isBlockedIp } from "../canonicalize/index.js";
import type { RetailPageData } from "../types.js";
import type { CollectOptions, RetailCollectorResult, RetailPageCollector } from "./types.js";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB per SPEC §6.3
const MAX_REDIRECTS = 3;
const RETAIL_TIMEOUT_MS = 5000;

async function assertDnsSafe(hostname: string): Promise<void> {
  const cleaned = hostname.replace(/^\[|\]$/g, "");
  if (isBlockedIp(cleaned)) {
    throw new Error("BLOCKED_HOST");
  }
  const records = await lookup(cleaned, { all: true });
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new Error("BLOCKED_HOST");
    }
  }
}

function looksLikeCaptchaOrLoginWall(html: string): boolean {
  const lower = html.toLowerCase();
  return (
    lower.includes("enter the characters you see below") ||
    lower.includes("g-recaptcha") ||
    lower.includes("hcaptcha") ||
    lower.includes("cf-challenge") ||
    lower.includes("verify you are human") ||
    (lower.includes("sign in to continue") && lower.length < 25000)
  );
}

function parseNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^0-9.]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) && cleaned.length > 0 ? n : null;
  }
  return null;
}

export function parseRetailHtml(html: string, url: string, observedAt: string): RetailPageData {
  const $ = cheerio.load(html);
  const title = $("title").first().text().trim() || $("h1").first().text().trim() || null;

  let brand: string | null = null;
  let model: string | null = null;
  let sku: string | null = null;
  let gtin: string | null = null;
  let color: string | null = null;
  let size: string | null = null;
  let observedPrice: number | null = null;
  let listPrice: number | null = null;
  let currency: string | null = null;

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const nodes: Record<string, unknown>[] = [];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") nodes.push(item as Record<string, unknown>);
        }
      } else if (parsed && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj["@graph"])) {
          for (const g of obj["@graph"]) {
            if (g && typeof g === "object") nodes.push(g as Record<string, unknown>);
          }
        } else {
          nodes.push(obj);
        }
      }

      for (const node of nodes) {
        const type = node["@type"];
        const isProduct =
          type === "Product" || (Array.isArray(type) && type.includes("Product"));
        if (!isProduct) continue;

        if (!brand) {
          const b = node["brand"];
          if (typeof b === "string") brand = b;
          else if (b && typeof b === "object" && typeof (b as Record<string, unknown>)["name"] === "string") {
            brand = (b as Record<string, unknown>)["name"] as string;
          }
        }
        if (!model && typeof node["model"] === "string") model = node["model"];
        if (!model && typeof node["name"] === "string") model = node["name"];
        if (!sku && typeof node["sku"] === "string") sku = node["sku"];
        if (!gtin) {
          for (const k of ["gtin13", "gtin12", "gtin", "gtin14"]) {
            if (typeof node[k] === "string") {
              gtin = node[k] as string;
              break;
            }
          }
        }
        if (!color && typeof node["color"] === "string") color = node["color"];
        if (!size && typeof node["size"] === "string") size = node["size"];

        const offers = node["offers"];
        const offerList = Array.isArray(offers) ? offers : offers ? [offers] : [];
        for (const o of offerList) {
          if (!o || typeof o !== "object") continue;
          const offer = o as Record<string, unknown>;
          if (observedPrice === null) {
            observedPrice = parseNumber(offer["price"] ?? offer["lowPrice"]);
          }
          if (!currency && typeof offer["priceCurrency"] === "string") {
            currency = offer["priceCurrency"];
          }
          if (listPrice === null) {
            const spec = offer["priceSpecification"];
            if (spec && typeof spec === "object") {
              listPrice = parseNumber((spec as Record<string, unknown>)["price"]);
            }
          }
        }
      }
    } catch {
      // ignore invalid JSON-LD block
    }
  });

  const attributes: Record<string, string> = {};
  if (color) attributes.color = color;
  if (size) attributes.size = size;

  return {
    url,
    title,
    brand,
    model,
    sku,
    gtin,
    variant_name: color ?? size ?? null,
    attributes,
    observed_price: observedPrice,
    currency,
    observed_at: observedPrice !== null ? observedAt : null,
    list_price: listPrice,
    list_price_kind: listPrice !== null ? "list" : null,
    list_price_source_url: listPrice !== null ? url : null
  };
}

export function createLiveRetailPageCollector(): RetailPageCollector {
  return {
    name: "retail_page",
    async fetchPage(canonicalUrl: string, opts: CollectOptions): Promise<RetailCollectorResult> {
      const timeoutMs = Math.min(RETAIL_TIMEOUT_MS, Math.max(500, opts.deadlineMs - Date.now()));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        let currentUrl = canonicalUrl;
        let redirects = 0;

        while (true) {
          const safe = assertSafeHttpUrl(currentUrl);
          await assertDnsSafe(safe.hostname);

          const res = await fetch(safe.toString(), {
            method: "GET",
            redirect: "manual",
            signal: controller.signal,
            headers: {
              "User-Agent": "ClearBuy/0.1 (+non-commercial product verifier)",
              Accept: "text/html,application/xhtml+xml"
            }
          });

          if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get("location");
            if (!loc || redirects >= MAX_REDIRECTS) {
              return { page: null, status: "blocked", note: "Too many redirects on product page." };
            }
            currentUrl = new URL(loc, safe).toString();
            redirects++;
            continue;
          }

          if (res.status === 403 || res.status === 429 || res.status === 401) {
            return {
              page: null,
              status: "blocked",
              note: `Retail page returned HTTP ${res.status}; fell back to URL metadata without retrying.`
            };
          }

          if (!res.ok) {
            return {
              page: null,
              status: "error",
              note: `Retail page returned HTTP ${res.status}.`
            };
          }

          const reader = res.body?.getReader();
          if (!reader) {
            return { page: null, status: "error", note: "Empty retail page body." };
          }
          const chunks: Uint8Array[] = [];
          let total = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              total += value.byteLength;
              if (total > MAX_BYTES) {
                await reader.cancel();
                break;
              }
              chunks.push(value);
            }
          }
          const html = Buffer.concat(chunks).toString("utf8");
          if (looksLikeCaptchaOrLoginWall(html)) {
            return {
              page: null,
              status: "blocked",
              note: "Retail page presented a CAPTCHA or login wall; fell back to URL metadata."
            };
          }

          return {
            page: parseRetailHtml(html, currentUrl, opts.asOf.toISOString()),
            status: "ok",
            note: null
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unknown error";
        if (msg === "BLOCKED_HOST") {
          return { page: null, status: "blocked", note: "Redirect targeted a private or disallowed host." };
        }
        if (controller.signal.aborted) {
          return { page: null, status: "timeout", note: "Retail page fetch timed out." };
        }
        return { page: null, status: "error", note: "Could not fetch retail page." };
      } finally {
        clearTimeout(timer);
      }
    }
  };
}
