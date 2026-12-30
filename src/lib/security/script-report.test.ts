import { describe, expect, it } from "vitest";

import { scriptReport } from "./script-report";

const report = (fields: Record<string, unknown>) =>
  scriptReport(JSON.stringify({ "csp-report": { "blocked-uri": "inline", "document-uri": "https://club.test/login", "effective-directive": "script-src-elem", ...fields } }), "club.test");

describe("scriptReport", () => {
  it("keeps what was stopped and where", () => {
    expect(report({ "line-number": 12, "source-file": "https://club.test/_next/static/chunks/a.js?v=1" })).toEqual({
      blocked: "inline",
      directive: "script-src-elem",
      page: "/login",
      source: "/_next/static/chunks/a.js:12",
    });
    expect(report({ "blocked-uri": "https://cdn.other.test/x.js?id=5" })?.blocked).toBe("https://cdn.other.test");
    expect(report({ "blocked-uri": "eval", "effective-directive": "", "violated-directive": "script-src 'self'" })).toMatchObject({ blocked: "eval", directive: "script-src" });
    expect(report({ "blocked-uri": "blob", "effective-directive": "worker-src" })?.blocked).toBe("blob");
  });

  it("drops ids, keys, numbers and search words from the address", () => {
    expect(report({ "document-uri": "https://club.test/admin/events/3f0c9d2e-1111-4222-8333-444455556666/scoring?q=สมชาย" })?.page).toBe("/admin/events/…/scoring");
    expect(report({ "document-uri": "https://club.test/apply/entry/0a1b2c3d4e5f60718293a4b5c6d7e8f9" })?.page).toBe("/apply/entry/…");
    expect(report({ "document-uri": "https://club.test/enroll/half-half-69" })?.page).toBe("/enroll/…");
  });

  it("ignores the visitor's add-ons, other sites and anything that is no report", () => {
    for (const scheme of ["chrome-extension", "moz-extension", "safari-web-extension", "webkit-masked-url"]) {
      expect(report({ "blocked-uri": scheme }), scheme).toBeNull();
      expect(report({ "source-file": `${scheme}://abc/x.js` }), scheme).toBeNull();
    }
    expect(report({ "document-uri": "https://other.test/login" })).toBeNull();
    expect(report({ "effective-directive": "img-src" })).toBeNull();
    expect(report({ "blocked-uri": "<b>name</b>" })).toBeNull();
    expect(scriptReport("not json", "club.test")).toBeNull();
    expect(scriptReport("null", "club.test")).toBeNull();
    expect(scriptReport("{}", "club.test")).toBeNull();
  });
});
