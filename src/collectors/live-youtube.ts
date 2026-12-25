import type { ProductIdentity, RawSource } from "../types.js";
import type { CollectOptions, OpinionCollector, OpinionCollectorResult } from "./types.js";

const COLLECTOR_TIMEOUT_MS = 6000;

export function createLiveYouTubeCollector(apiKey?: string): OpinionCollector {
  return {
    name: "youtube",
    async collect(identity: ProductIdentity, opts: CollectOptions): Promise<OpinionCollectorResult> {
      const key = apiKey ?? process.env.YOUTUBE_API_KEY;
      if (!key) {
        return {
          sources: [],
          status: "not_configured",
          note: "YOUTUBE_API_KEY is not set; YouTube live collector skipped."
        };
      }

      const query = [identity.brand, identity.model, identity.variant.name, "review"]
        .filter(Boolean)
        .join(" ")
        .trim();
      const timeoutMs = Math.min(COLLECTOR_TIMEOUT_MS, Math.max(500, opts.deadlineMs - Date.now()));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
        searchUrl.searchParams.set("part", "snippet");
        searchUrl.searchParams.set("type", "video");
        searchUrl.searchParams.set("maxResults", "10");
        searchUrl.searchParams.set("order", "date");
        searchUrl.searchParams.set("q", query);
        searchUrl.searchParams.set("key", key);

        const res = await fetch(searchUrl.toString(), { signal: controller.signal });
        if (res.status === 403 || res.status === 429) {
          return {
            sources: [],
            status: "blocked",
            note: `YouTube Data API returned HTTP ${res.status}.`
          };
        }
        if (!res.ok) {
          return {
            sources: [],
            status: "error",
            note: `YouTube Data API returned HTTP ${res.status}.`
          };
        }

        const data = (await res.json()) as {
          items?: Array<{
            id?: { videoId?: string };
            snippet?: {
              title?: string;
              description?: string;
              publishedAt?: string;
              channelTitle?: string;
            };
          }>;
        };

        const sources: RawSource[] = [];
        for (const item of data.items ?? []) {
          const videoId = item.id?.videoId;
          const snip = item.snippet;
          if (!videoId || !snip?.title) continue;
          sources.push({
            source_id: `yt-${videoId}`,
            platform: "youtube",
            url: `https://www.youtube.com/watch?v=${videoId}`,
            title: snip.title,
            text: snip.description || snip.title,
            published_at: snip.publishedAt ?? null,
            date_precision: snip.publishedAt ? "day" : "unknown",
            community_or_channel: snip.channelTitle ?? null
          });
        }

        return { sources, status: "ok", note: null };
      } catch {
        if (controller.signal.aborted) {
          return { sources: [], status: "timeout", note: "YouTube collector timed out." };
        }
        return { sources: [], status: "error", note: "YouTube collector encountered a network error." };
      } finally {
        clearTimeout(timer);
      }
    }
  };
}
