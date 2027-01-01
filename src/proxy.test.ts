import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { proxy } from "./proxy";

vi.mock("@/lib/supabase/env", () => ({ getSupabasePublicConfig: vi.fn(), hasSupabasePublicConfig: () => false }));

const open = (path: string, headers: Record<string, string> = {}) => proxy(new NextRequest(`https://peagc.example${path}`, { headers }));
const mark = (policy: string | null) => /'nonce-([0-9a-f]{32})'/.exec(policy ?? "")?.[1];

describe("proxy", () => {
  it("gives the page the mark that the browser is told about, also over a policy that is already on the request", async () => {
    const response = await open("/login", { "content-security-policy": "frame-ancestors 'self'", "sec-fetch-dest": "document" });
    const told = mark(response.headers.get("content-security-policy-report-only"));
    expect(told).toBeTruthy();
    // How a changed request header travels from the proxy to the page.
    expect(mark(response.headers.get("x-middleware-request-content-security-policy"))).toBe(told);
    // Report-only: nothing is enforced on the way back.
    expect(response.headers.get("content-security-policy")).toBeNull();
    expect(mark((await open("/login")).headers.get("content-security-policy-report-only"))).not.toBe(told);
  });

  it("leaves data requests alone", async () => {
    for (const response of [await open("/api/version"), await open("/login", { "sec-fetch-dest": "empty" })]) {
      expect(response.headers.get("content-security-policy-report-only")).toBeNull();
      expect(response.headers.get("x-middleware-request-content-security-policy")).toBeNull();
    }
  });
});
