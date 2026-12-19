import type { Page } from "@playwright/test";

/** Collects uncaught page errors and console errors so a test can assert there were none. */
export function watchPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

/**
 * Performance budget per page, measured by the browser (Navigation Timing) after `page.goto`.
 * Generous on purpose: the GitHub runner is in the US and the site runs in Tokyo, and the first
 * request after a deploy may start a cold function. A page over budget fails the smoke test;
 * every run logs the numbers so a slow drift is visible before it fails. Override with
 * SMOKE_BUDGET_SERVER_MS / SMOKE_BUDGET_LOAD_MS.
 */
export const budget = {
  loadMs: Number(process.env.SMOKE_BUDGET_LOAD_MS ?? 6000),
  serverMs: Number(process.env.SMOKE_BUDGET_SERVER_MS ?? 3000),
};

/**
 * `serverMs`: request sent → whole HTML received. Pages stream, so the first byte can come before
 * the server has finished; the end of the document is when the server's work is done.
 * `loadMs`: navigation start → load event (scripts, fonts and images included).
 */
export async function pageTiming(page: Page) {
  const timing = await page.evaluate(() => {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (!entry) return null;
    const end = entry.loadEventEnd > 0 ? entry.loadEventEnd : entry.domContentLoadedEventEnd;
    return { loadMs: Math.round(end - entry.startTime), serverMs: Math.round(entry.responseEnd - entry.requestStart) };
  });
  if (timing) console.log(`[timing] ${new URL(page.url()).pathname}${new URL(page.url()).search}  html ${timing.serverMs} ms  load ${timing.loadMs} ms`);
  return timing;
}
