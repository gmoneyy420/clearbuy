import type {
  CollectorStatus,
  ProductIdentity,
  RawSource,
  RetailPageData
} from "../types.js";

export interface CollectOptions {
  asOf: Date;
  deadlineMs: number;
  signal?: AbortSignal;
}

export interface OpinionCollectorResult {
  sources: RawSource[];
  status: CollectorStatus["status"];
  note?: string | null;
}

export interface RetailCollectorResult {
  page: RetailPageData | null;
  status: CollectorStatus["status"];
  note?: string | null;
}

export interface OpinionCollector {
  readonly name: "reddit" | "youtube";
  collect(identity: ProductIdentity, opts: CollectOptions): Promise<OpinionCollectorResult>;
}

export interface RetailPageCollector {
  readonly name: "retail_page";
  fetchPage(canonicalUrl: string, opts: CollectOptions): Promise<RetailCollectorResult>;
}

export interface CollectorSuite {
  reddit: OpinionCollector;
  youtube: OpinionCollector;
  retailPage: RetailPageCollector;
}
