import { describe, expect, it } from "vitest";

import nextConfig from "../../../next.config";
import { SCRIPT_POLICY_HEADER, isPageRequest, scriptPolicy } from "./script-policy";

describe("scriptPolicy", () => {
  it("lets only marked scripts run, or this site's own where there is no mark", () => {
    expect(scriptPolicy("abc")).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'; worker-src 'self' blob:; report-uri /api/csp-report");
    expect(scriptPolicy()).toBe("script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; report-uri /api/csp-report");
  });

  it("only reports for now", () => {
    expect(SCRIPT_POLICY_HEADER).toBe("Content-Security-Policy-Report-Only");
  });

  it("has no other policy header on pages, which would hide the mark on Vercel", async () => {
    const rules = await nextConfig.headers!();
    const pages = rules.filter(({ headers }) => headers.some(({ key }) => key.toLowerCase() === "content-security-policy")).map(({ source }) => source);
    expect(pages).toEqual(["/sw.js"]);
  });
});

describe("isPageRequest", () => {
  it("is for pages, also from a browser that does not say what it asks for", () => {
    expect(isPageRequest(new Headers({ "sec-fetch-dest": "document" }), "/login")).toBe(true);
    expect(isPageRequest(new Headers(), "/login")).toBe(true);
    expect(isPageRequest(new Headers({ "sec-fetch-dest": "empty" }), "/login")).toBe(false);
    expect(isPageRequest(new Headers(), "/api/version")).toBe(false);
  });
});
