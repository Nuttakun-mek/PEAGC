import { describe, expect, it } from "vitest";

import { SCRIPT_POLICY_HEADER, isPageRequest, scriptPolicy } from "./script-policy";

describe("scriptPolicy", () => {
  it("lets only marked scripts run, or this site's own where there is no mark", () => {
    expect(scriptPolicy("abc")).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'; worker-src 'self' blob:; report-uri /api/csp-report");
    expect(scriptPolicy()).toBe("script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; report-uri /api/csp-report");
  });

  it("only reports for now", () => {
    expect(SCRIPT_POLICY_HEADER).toBe("Content-Security-Policy-Report-Only");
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
