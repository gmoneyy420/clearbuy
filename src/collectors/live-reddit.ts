import type { ProductIdentity, RawSource } from "../types.js";
import type { CollectOptions, OpinionCollector, OpinionCollectorResult } from "./types.js";

const COLLECTOR_TIMEOUT_MS = 6000;

export function createLiveRedditCollector(): OpinionCollector {
  return {
    name: "reddit",
    async collect(identity: ProductIdentity, opts: CollectOptions): Promise<OpinionCollectorResult> {
      const query = [identity.brand, identity.model, identity.variant.name].filter(Boolean).join(" ").trim();
      if (!query) {
        return { sources: [], status: "error", note: "No product query for Reddit search." };
      }

      const timeoutMs = Math.min(COLLECTOR_TIMEOUT_MS, Math.max(500, opts.deadlineMs - Date.now()));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const searchUrl = new URL("https://www.reddit.com/search.json");
        searchUrl.searchParams.set("q", query);
        searchUrl.searchParams.set("sort", "new");
        searchUrl.searchParams.set("t", "year");
        searchUrl.searchParams.set("limit", "15");

        const res = await fetch(searchUrl.toString(), {
          signal: controller.signal,
          headers: {
            "User-Agent": "ClearBuy/0.1 (non-commercial research)",
            Accept: "application/json"
          }
        });

        if (res.status === 403 || res.status === 429) {
          return {
            sources: [],
            status: "blocked",
            note: `Reddit returned HTTP ${res.status}; not bypassing or retrying.`
          };
        }
        if (!res.ok) {
          return {
            sources: [],
            status: "error",
            note: `Reddit returned HTTP ${res.status}.`
          };
        }

        const data = (await res.json()) as {
          data?: {
            children?: Array<{
              data?: {
                id?: string;
                permalink?: string;
                title?: string;
                selftext?: string;
                created_utc?: number;
                subreddit_name_prefixed?: string;
              };
            }>;
          };
        };

        const children = data.data?.children ?? [];
        const sources: RawSource[] = [];
        for (const child of children) {
          const post = child.data;
          if (!post?.id || !post.permalink || !post.title) continue;
          const publishedAt =
            typeof post.created_utc === "number"
              ? new Date(post.created_utc * 1000).toISOString()
              : null;
          sources.push({
            source_id: `rd-${post.id}`,
            platform: "reddit",
            url: `https://www.reddit.com${post.permalink}`,
            title: post.title,
            text: (post.selftext || post.title).slice(0, 2000),
            published_at: publishedAt,
            date_precision: publishedAt ? "day" : "unknown",
            community_or_channel: post.subreddit_name_prefixed ?? null
          });
        }

        return { sources, status: "ok", note: null };
      } catch {
        if (controller.signal.aborted) {
          return { sources: [], status: "timeout", note: "Reddit collector timed out." };
        }
        return { sources: [], status: "error", note: "Reddit collector encountered a network error." };
      } finally {
        clearTimeout(timer);
      }
    }
  };
}
