import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  CollectorStatus,
  ProductIdentity,
  RawSource,
  RetailPageData
} from "../types.js";
import type {
  CollectorSuite,
  CollectOptions,
  OpinionCollectorResult,
  RetailCollectorResult
} from "./types.js";

export interface FixtureEntry {
  id: string;
  match_urls: string[];
  match_names: string[];
  retail_page?: RetailPageData | null;
  retail_status?: CollectorStatus["status"];
  retail_note?: string | null;
  reddit_status?: CollectorStatus["status"];
  reddit_note?: string | null;
  youtube_status?: CollectorStatus["status"];
  youtube_note?: string | null;
  sources: RawSource[];
}

interface FixtureCatalog {
  entries: FixtureEntry[];
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CATALOG_PATH = resolve(__dirname, "../../fixtures/catalog.json");

let cachedCatalog: FixtureCatalog | null = null;

export function loadFixtureCatalog(path = DEFAULT_CATALOG_PATH): FixtureCatalog {
  if (path === DEFAULT_CATALOG_PATH && cachedCatalog) {
    return cachedCatalog;
  }
  const raw = readFileSync(path, "utf8");
  const parsed = JSON.parse(raw) as FixtureCatalog;
  if (path === DEFAULT_CATALOG_PATH) {
    cachedCatalog = parsed;
  }
  return parsed;
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function findFixtureForUrl(catalog: FixtureCatalog, canonicalUrl: string): FixtureEntry | null {
  const lowerUrl = canonicalUrl.toLowerCase();
  for (const entry of catalog.entries) {
    for (const pattern of entry.match_urls) {
      if (lowerUrl.includes(pattern.toLowerCase())) {
        return entry;
      }
    }
  }
  return null;
}

export function findFixtureForIdentity(
  catalog: FixtureCatalog,
  identity: ProductIdentity
): FixtureEntry | null {
  const combined = normalize(
    [identity.brand ?? "", identity.model ?? "", identity.variant.name ?? "", identity.retailer_product_id ?? ""].join(" ")
  );
  if (!combined) return null;

  // Prefer exact/longest match first
  let best: { entry: FixtureEntry; score: number } | null = null;
  for (const entry of catalog.entries) {
    for (const name of entry.match_names) {
      const normName = normalize(name);
      if (!normName) continue;
      if (combined === normName || combined.includes(normName) || normName.includes(combined)) {
        const score = normName.length;
        if (!best || score > best.score) {
          best = { entry, score };
        }
      }
    }
  }
  return best?.entry ?? null;
}

export function createFixtureCollectorSuite(catalogPath = DEFAULT_CATALOG_PATH): CollectorSuite {
  const catalog = loadFixtureCatalog(catalogPath);

  return {
    retailPage: {
      name: "retail_page",
      async fetchPage(canonicalUrl: string, _opts: CollectOptions): Promise<RetailCollectorResult> {
        const entry = findFixtureForUrl(catalog, canonicalUrl);
        if (!entry) {
          return {
            page: null,
            status: "ok",
            note: "No fixture retail page matched this URL; using URL metadata."
          };
        }
        return {
          page: entry.retail_page ?? null,
          status: entry.retail_status ?? "ok",
          note: entry.retail_note ?? null
        };
      }
    },
    reddit: {
      name: "reddit",
      async collect(identity: ProductIdentity, _opts: CollectOptions): Promise<OpinionCollectorResult> {
        const entry = findFixtureForIdentity(catalog, identity);
        if (!entry) {
          return { sources: [], status: "ok", note: "No fixture Reddit posts matched." };
        }
        const status = entry.reddit_status ?? "ok";
        if (status !== "ok") {
          return { sources: [], status, note: entry.reddit_note ?? `Reddit collector ${status}` };
        }
        return {
          sources: entry.sources.filter((s) => s.platform === "reddit"),
          status: "ok",
          note: entry.reddit_note ?? null
        };
      }
    },
    youtube: {
      name: "youtube",
      async collect(identity: ProductIdentity, _opts: CollectOptions): Promise<OpinionCollectorResult> {
        const entry = findFixtureForIdentity(catalog, identity);
        if (!entry) {
          return { sources: [], status: "ok", note: "No fixture YouTube videos matched." };
        }
        const status = entry.youtube_status ?? "ok";
        if (status !== "ok") {
          return { sources: [], status, note: entry.youtube_note ?? `YouTube collector ${status}` };
        }
        return {
          sources: entry.sources.filter((s) => s.platform === "youtube"),
          status: "ok",
          note: entry.youtube_note ?? null
        };
      }
    }
  };
}
