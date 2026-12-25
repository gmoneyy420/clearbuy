import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright-core";
import type { FastifyInstance } from "fastify";
import { createServer } from "../../src/server.js";
import { urlHasAnyDisallowedParamOrHost } from "../../src/canonicalize/index.js";

const CHROME_PATH = "/usr/bin/google-chrome";
const FIXED_CLOCK = () => new Date("2026-12-25T16:00:00.000Z");

describe("Mobile Web E2E Tests (AT-01, AT-11, AT-28, AT-45, AT-46, AT-47)", () => {
  let app: FastifyInstance;
  let baseUrl: string;
  let browser: Browser;

  beforeAll(async () => {
    app = createServer({ mode: "fixture", clock: FIXED_CLOCK, logSink: () => {} });
    baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"]
    });
  });

  afterAll(async () => {
    await browser?.close();
    await app?.close();
  });

  it("AT-01: 390x844 viewport renders full Buying Verdict Card with identity, verdict, coverage, opinions, flagged/excluded, and price sections", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.fill("#query-input", "https://shop.example.com/dp/B08WAVELITE?tag=bad-20&utm_source=ig");
    await page.click("#submit-btn");

    await page.waitForSelector("#verdict-card:not([hidden])");

    // AT-01: all required sections present
    const banner = await page.textContent(".sample-banner");
    expect(banner).toContain("Sample data");

    for (const sec of ["verdict", "identity", "highlights", "opinions", "flagged", "price", "source-status"]) {
      const visible = await page.locator(`[data-section="${sec}"]`).isVisible();
      expect(visible).toBe(true);
    }

    await context.close();
  });

  it("AT-11: rendered card has zero buy/checkout/affiliate links and every external link has rel='noopener noreferrer'", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.fill("#query-input", "https://shop.example.com/dp/B08WAVELITE?tag=bad-20&utm_source=ig");
    await page.click("#submit-btn");
    await page.waitForSelector("#verdict-card:not([hidden])");

    const links = await page.evaluate(() =>
      Array.from(document.querySelectorAll("a[href]")).map((a) => ({
        href: a.getAttribute("href") || "",
        rel: a.getAttribute("rel") || "",
        text: (a.textContent || "").trim()
      }))
    );
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) {
      expect(urlHasAnyDisallowedParamOrHost(l.href)).toBe(false);
      expect(l.text.toLowerCase()).not.toMatch(/\b(buy|checkout|shop now|add to cart)\b/);
      if (/^https?:\/\//i.test(l.href)) {
        expect(l.rel).toBe("noopener noreferrer");
      }
    }
    await context.close();
  });

  it("AT-28: flagged sources appear in 'Flagged or excluded sources' with plain-language reasons and matched text", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.fill("#query-input", "https://shop.example.com/dp/B08WAVELITE");
    await page.click("#submit-btn");
    await page.waitForSelector("#verdict-card:not([hidden])");

    await page.locator('[data-section="flagged"] summary').click();
    const flaggedText = await page.locator('[data-section="flagged"]').textContent();
    expect(flaggedText).toContain("SP-01");
    expect(flaggedText).toContain("SP-02");
    expect(flaggedText).toContain("SP-03");
    expect(flaggedText).toContain("SP-04");
    expect(flaggedText).toContain("SP-05");
    expect(flaggedText).toContain("SP-06");
    expect(flaggedText).toContain("WAVE15");
    await context.close();
  });

  it("AT-45: 320x568, 390x844, and 412x915 have zero horizontal scroll, >=16px body text, and >=44x44px tap targets", async () => {
    const viewports = [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 412, height: 915 }
    ];

    for (const vp of viewports) {
      const context = await browser.newContext({ viewport: vp });
      const page = await context.newPage();
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.fill("#query-input", "https://shop.example.com/dp/B08WAVELITE");
      await page.click("#submit-btn");
      await page.waitForSelector("#verdict-card:not([hidden])");

      const metrics = await page.evaluate(() => {
        const scrollWidth = document.documentElement.scrollWidth;
        const innerWidth = window.innerWidth;
        const bodyFontSize = parseFloat(getComputedStyle(document.body).fontSize);

        const interactive = Array.from(
          document.querySelectorAll("button, a[href], summary")
        ).filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        });

        const smallTargets = interactive
          .map((el) => {
            const r = el.getBoundingClientRect();
            return {
              tag: el.tagName,
              text: (el.textContent || "").trim().slice(0, 30),
              w: Math.round(r.width),
              h: Math.round(r.height)
            };
          })
          .filter((t) => t.w < 44 || t.h < 44);

        return { scrollWidth, innerWidth, bodyFontSize, smallTargets };
      });

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
      expect(metrics.bodyFontSize).toBeGreaterThanOrEqual(16);
      expect(metrics.smallTargets).toEqual([]);
      await context.close();
    }
  });

  it("AT-46: iOS Safari emulation input font-size is >= 16px on focus to prevent zoom", async () => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.focus("#query-input");

    const inputFontSizes = await page.evaluate(() => {
      const q = parseFloat(getComputedStyle(document.getElementById("query-input")!).fontSize);
      const v = parseFloat(getComputedStyle(document.getElementById("variant-input")!).fontSize);
      return { q, v };
    });
    expect(inputFontSizes.q).toBeGreaterThanOrEqual(16);
    expect(inputFontSizes.v).toBeGreaterThanOrEqual(16);
    await context.close();
  });

  it("AT-47: full check sets zero cookies, zero localStorage/sessionStorage, and makes zero third-party requests", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const requestOrigins: string[] = [];
    const expectedOrigin = new URL(baseUrl).origin;

    page.on("request", (req) => {
      requestOrigins.push(new URL(req.url()).origin);
    });

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.fill("#query-input", "https://shop.example.com/dp/B08WAVELITE");
    await page.click("#submit-btn");
    await page.waitForSelector("#verdict-card:not([hidden])");

    const cookies = await context.cookies();
    expect(cookies).toEqual([]);

    const storage = await page.evaluate(() => ({
      localLen: window.localStorage.length,
      sessionLen: window.sessionStorage.length
    }));
    expect(storage.localLen).toBe(0);
    expect(storage.sessionLen).toBe(0);

    for (const origin of requestOrigins) {
      expect(origin).toBe(expectedOrigin);
    }

    // Also verify AT-03 UI behavior: whitespace submit shows inline error and preserves input
    await page.fill("#query-input", "   ");
    await page.click("#submit-btn");
    await page.waitForSelector("#inline-error:not([hidden])");
    expect(await page.inputValue("#query-input")).toBe("   ");

    await context.close();
  });
});
