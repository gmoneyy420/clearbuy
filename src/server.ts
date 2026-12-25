import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { ZodError } from "zod";
import { canonicalizeInput } from "./canonicalize/index.js";
import { assembleBuyingVerdictCard } from "./card/index.js";
import { createFixtureCollectorSuite } from "./collectors/fixture.js";
import { createLiveRedditCollector } from "./collectors/live-reddit.js";
import { createLiveRetailPageCollector } from "./collectors/live-retail.js";
import { createLiveYouTubeCollector } from "./collectors/live-youtube.js";
import type { CollectorSuite } from "./collectors/types.js";
import { AppError, formatErrorEnvelope } from "./http/errors.js";
import { FixedWindowRateLimiter } from "./http/rate-limit.js";
import { applySecurityHeaders } from "./http/security-headers.js";
import { resolveProductIdentity } from "./identity/index.js";
import {
  type CollectorStatus,
  type DataMode,
  type RawSource,
  type RetailPageData,
  VerdictRequestSchema
} from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, "../public");

export const APP_VERSION = "0.1.0";
export const DEFAULT_OVERALL_DEADLINE_MS = 15_000;

export interface SafeLogEntry {
  method: string;
  route: string;
  status: number;
  duration_ms: number;
}

export interface CreateServerOptions {
  mode?: DataMode;
  liveEnabled?: boolean;
  clock?: () => Date;
  overallDeadlineMs?: number;
  fixtureCollectors?: CollectorSuite;
  liveCollectors?: CollectorSuite;
  rateLimiter?: FixedWindowRateLimiter;
  logSink?: (entry: SafeLogEntry) => void;
  injectUnexpectedError?: boolean;
}

function raceWithDeadline<T>(promise: Promise<T>, remainingMs: number): Promise<{ timedOut: true } | { timedOut: false; value: T }> {
  if (remainingMs <= 0) {
    return Promise.resolve({ timedOut: true });
  }
  return new Promise((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => resolvePromise({ timedOut: true }), remainingMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolvePromise({ timedOut: false, value });
      },
      (err) => {
        clearTimeout(timer);
        rejectPromise(err);
      }
    );
  });
}

export function createServer(opts: CreateServerOptions = {}): FastifyInstance {
  const defaultMode: DataMode =
    opts.mode ?? (process.env.CLEARBUY_MODE === "live" ? "live" : "fixture");
  const liveEnabled = opts.liveEnabled ?? defaultMode === "live";
  const clock = opts.clock ?? (() => new Date());
  const overallDeadlineMs = opts.overallDeadlineMs ?? DEFAULT_OVERALL_DEADLINE_MS;
  const rateLimiter =
    opts.rateLimiter ??
    new FixedWindowRateLimiter({ maxRequests: 20, windowMs: 10 * 60 * 1000 });

  const fixtureSuite = opts.fixtureCollectors ?? createFixtureCollectorSuite();
  const liveSuite: CollectorSuite = opts.liveCollectors ?? {
    retailPage: createLiveRetailPageCollector(),
    reddit: createLiveRedditCollector(),
    youtube: createLiveYouTubeCollector()
  };

  const logSink =
    opts.logSink ??
    ((entry: SafeLogEntry) => {
      // Strictly scrubbed log line: method, route, status, duration only (SPEC §7.10, AT-49)
      process.stdout.write(JSON.stringify(entry) + "\n");
    });

  // Disable Fastify's built-in logger so IP, user-agent, and query text are never logged
  const app = Fastify({
    logger: false,
    bodyLimit: 4096
  });

  // Attach start time for duration logging
  app.addHook("onRequest", async (req, reply) => {
    (req as unknown as { __startTime: number }).__startTime = Date.now();
    const isApi = req.url.startsWith("/api/") || req.url === "/healthz";
    applySecurityHeaders(reply, isApi);
  });

  app.addHook("onResponse", async (req, reply) => {
    const start = (req as unknown as { __startTime?: number }).__startTime ?? Date.now();
    // Strip any query string from logged route
    const cleanRoute = req.url.split("?")[0] ?? "/";
    logSink({
      method: req.method,
      route: cleanRoute,
      status: reply.statusCode,
      duration_ms: Math.max(0, Date.now() - start)
    });
  });

  // Serve only the static single page assets (/, /app.js, /styles.css)
  app.register(fastifyStatic, {
    root: PUBLIC_DIR,
    prefix: "/",
    index: "index.html",
    decorateReply: false,
    allowedPath: (pathName) =>
      pathName === "/" ||
      pathName === "/index.html" ||
      pathName === "/app.js" ||
      pathName === "/styles.css"
  });

  app.get("/healthz", async (_req, reply) => {
    applySecurityHeaders(reply, true);
    return reply.code(200).send({
      ok: true,
      mode: defaultMode,
      version: APP_VERSION
    });
  });

  app.post("/api/v1/verdict", async (req, reply) => {
    applySecurityHeaders(reply, true);

    if (opts.injectUnexpectedError) {
      throw new Error("Simulated internal secret=sk_live_12345 upstream body");
    }

    // Rate limit by client IP (in-memory only, never logged)
    const clientIp = req.ip || "unknown";
    const rl = rateLimiter.check(clientIp);
    if (!rl.allowed) {
      throw new AppError(
        429,
        "RATE_LIMITED",
        "Too many requests. Please wait a few minutes and try again.",
        true
      );
    }

    let parsedBody: ReturnType<typeof VerdictRequestSchema.parse>;
    try {
      parsedBody = VerdictRequestSchema.parse(req.body);
    } catch (err) {
      const msg =
        err instanceof ZodError
          ? err.issues[0]?.message ?? "Please enter a product link or name."
          : "Please enter a product link or name.";
      throw new AppError(400, "INVALID_INPUT", msg, false);
    }

    const requestedMode: DataMode = parsedBody.mode ?? defaultMode;
    if (requestedMode === "live" && !liveEnabled) {
      throw new AppError(
        403,
        "MODE_DISABLED",
        "Live mode is disabled on this server. Use fixture mode instead.",
        false
      );
    }

    const suite = requestedMode === "live" ? liveSuite : fixtureSuite;
    const asOf = clock();
    const deadlineMs = Date.now() + overallDeadlineMs;

    const canonical = canonicalizeInput(parsedBody.query);
    const sourceStatus: CollectorStatus[] = [];

    let retailPage: RetailPageData | null = null;
    if (canonical.input_type === "url" && canonical.canonical_url) {
      const remaining = deadlineMs - Date.now();
      const retailRace = await raceWithDeadline(
        suite.retailPage.fetchPage(canonical.canonical_url, { asOf, deadlineMs }),
        remaining
      );
      if (retailRace.timedOut) {
        sourceStatus.push({
          collector: "retail_page",
          status: "timeout",
          note: "Retail page fetch exceeded the overall deadline."
        });
        if (!canonical.slug_text && !canonical.retailer_product_id) {
          throw new AppError(
            504,
            "TIMEOUT",
            "Checking this product took too long before the product could be identified. Please try again.",
            true
          );
        }
      } else {
        retailPage = retailRace.value.page;
        sourceStatus.push({
          collector: "retail_page",
          status: retailRace.value.status,
          note: retailRace.value.note ?? null
        });
      }
    }

    const identity = resolveProductIdentity(canonical, retailPage, parsedBody.variant_hint);

    // Collect opinions in parallel against the overall deadline
    const remainingForOpinions = deadlineMs - Date.now();
    const [redditRace, youtubeRace] = await Promise.all([
      raceWithDeadline(
        suite.reddit.collect(identity, { asOf, deadlineMs }),
        remainingForOpinions
      ),
      raceWithDeadline(
        suite.youtube.collect(identity, { asOf, deadlineMs }),
        remainingForOpinions
      )
    ]);

    const rawSources: RawSource[] = [];
    if (redditRace.timedOut) {
      sourceStatus.push({
        collector: "reddit",
        status: "timeout",
        note: "Reddit collector exceeded the overall deadline."
      });
    } else {
      rawSources.push(...redditRace.value.sources);
      sourceStatus.push({
        collector: "reddit",
        status: redditRace.value.status,
        note: redditRace.value.note ?? null
      });
    }

    if (youtubeRace.timedOut) {
      sourceStatus.push({
        collector: "youtube",
        status: "timeout",
        note: "YouTube collector exceeded the overall deadline."
      });
    } else {
      rawSources.push(...youtubeRace.value.sources);
      sourceStatus.push({
        collector: "youtube",
        status: youtubeRace.value.status,
        note: youtubeRace.value.note ?? null
      });
    }

    const opinionStatuses = sourceStatus.filter(
      (s) => s.collector === "reddit" || s.collector === "youtube"
    );
    const allOpinionsFailed =
      opinionStatuses.length > 0 && opinionStatuses.every((s) => s.status !== "ok");
    const allTimedOut =
      opinionStatuses.length > 0 && opinionStatuses.every((s) => s.status === "timeout");

    const card = assembleBuyingVerdictCard({
      canonical,
      identity,
      rawSources,
      retailPage,
      sourceStatus,
      dataMode: requestedMode,
      asOf,
      generatedAt: clock()
    });

    // Per SPEC §6.2 / §7.9 / AT-39 / AT-40:
    // If all opinion sources failed (not merely timed out with known identity, which returns 200 partial card)
    // and no price data exists either, return 502 ALL_SOURCES_UNAVAILABLE with partial_card.
    if (allOpinionsFailed && !allTimedOut && card.price_context.status === "unavailable") {
      throw new AppError(
        502,
        "ALL_SOURCES_UNAVAILABLE",
        "All opinion sources are currently unavailable and no price data could be retrieved. Please try again later.",
        true,
        card
      );
    }

    return reply.code(200).send({ ok: true, card });
  });

  // Strict 404 handler for all unknown routes (AT-50)
  app.setNotFoundHandler(async (_req, reply) => {
    applySecurityHeaders(reply, true);
    return reply.code(404).send({
      ok: false,
      error: {
        code: "NOT_FOUND",
        message: "The requested route does not exist.",
        retryable: false
      }
    });
  });

  // Centralized error handler — never leaks stack traces, secrets, or upstream bodies (AT-44)
  app.setErrorHandler(async (err, _req, reply) => {
    applySecurityHeaders(reply, true);

    if (err instanceof AppError) {
      return reply.code(err.statusCode).send(formatErrorEnvelope(err));
    }

    const fastifyErr = err as { code?: string; statusCode?: number };
    if (
      fastifyErr.code === "FST_ERR_CTP_BODY_TOO_LARGE" ||
      fastifyErr.code === "FST_ERR_CTP_INVALID_JSON_BODY" ||
      fastifyErr.code === "FST_ERR_CTP_INVALID_CONTENT_LENGTH" ||
      fastifyErr.statusCode === 400 ||
      fastifyErr.statusCode === 413
    ) {
      const appErr = new AppError(
        400,
        "INVALID_INPUT",
        "Request body must be valid JSON up to 4 KB.",
        false
      );
      return reply.code(400).send(formatErrorEnvelope(appErr));
    }

    const internalErr = new AppError(
      500,
      "INTERNAL",
      "Something went wrong while building the verdict card. Please try again.",
      true
    );
    return reply.code(500).send(formatErrorEnvelope(internalErr));
  });

  return app;
}
