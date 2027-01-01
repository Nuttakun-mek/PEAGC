import { describe, expect, it } from "vitest";

import { safeNextPath } from "./safe-next";

describe("safeNextPath", () => {
  it.each(["/", "/member", "/member#events", "/admin/lessons?tab=day&date=2027-01-05#list", "/apply/open-2570", "/login?next=//other.example"])(
    "keeps our own page %s",
    (path) => {
      expect(safeNextPath(path, "/fallback")).toBe(path);
    },
  );

  it.each([
    "https://other.example/x",
    "//other.example/x",
    "/\\other.example/x",
    "/\\/other.example/x",
    "\\\\other.example/x",
    "/\t/other.example/x",
    "/\n/other.example/x",
    "/\r\\other.example/x",
    " //other.example/x",
    "javascript:alert(1)",
  ])("refuses %j, which a browser reads as another address", (value) => {
    expect(safeNextPath(value, "/fallback")).toBe("/fallback");
  });

  it.each(["/.//other.example/x", "/..//other.example/x", "/%2e//other.example/x", "/member/..//other.example/x", "/./\\other.example/x"])(
    "refuses %j, which becomes another address once its dots are resolved",
    (value) => {
      expect(safeNextPath(value, "/fallback")).toBe("/fallback");
    },
  );

  it("refuses what is missing, broken or sent twice", () => {
    for (const value of [undefined, null, "", "member", "//", "/\\", ["/member", "/member"], new File([], "next")]) {
      expect(safeNextPath(value, "/fallback")).toBe("/fallback");
    }
  });

  it("gives back the plain form, so it can be compared with a known page", () => {
    expect(safeNextPath("/account/./password", "/")).toBe("/account/password");
  });
});
