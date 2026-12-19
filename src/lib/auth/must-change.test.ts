import { describe, expect, it } from "vitest";

import { mustChangePassword, mustChangeRedirect, temporaryPassword } from "./must-change";

describe("mustChangePassword", () => {
  it("reads the flag from app_metadata", () => {
    expect(mustChangePassword({ must_change_password: true })).toBe(true);
    expect(mustChangePassword({ must_change_password: false })).toBe(false);
    expect(mustChangePassword({ must_change_password: "true" })).toBe(false);
    expect(mustChangePassword(undefined)).toBe(false);
    expect(mustChangePassword(null)).toBe(false);
  });
});

describe("mustChangeRedirect", () => {
  it("sends a flagged member's page loads to the change-password screen", () => {
    expect(mustChangeRedirect("/member", "GET", true)).toBe("/account/password?status=must-change");
    expect(mustChangeRedirect("/admin/members", "GET", true)).toBe("/account/password?status=must-change");
    expect(mustChangeRedirect("/", "GET", true)).toBe("/account/password?status=must-change");
  });

  it("lets through the change-password screen and what signing in needs", () => {
    for (const path of ["/account/password", "/login", "/auth/confirm", "/api/version", "/_next/static/x.js", "/forgot-password", "/privacy"]) {
      expect(mustChangeRedirect(path, "GET", true)).toBeNull();
    }
  });

  it("never redirects unflagged members or form posts", () => {
    expect(mustChangeRedirect("/member", "GET", false)).toBeNull();
    expect(mustChangeRedirect("/member", "POST", true)).toBeNull();
  });

  it("does not treat look-alike paths as allowed", () => {
    expect(mustChangeRedirect("/account/password-other", "GET", true)).toBe("/account/password?status=must-change");
    expect(mustChangeRedirect("/loginx", "GET", true)).toBe("/account/password?status=must-change");
  });
});

describe("temporaryPassword", () => {
  it("is 12 characters from the unambiguous alphabet", () => {
    for (let i = 0; i < 50; i += 1) {
      const value = temporaryPassword();
      expect(value).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789]{12}$/);
    }
  });

  it("skips bytes that would bias the result", () => {
    let call = 0;
    // First batch: only biased bytes (>= 216 for a 54-letter alphabet), then zeros → "A".
    const value = temporaryPassword((length) => new Uint8Array(length).fill(call++ === 0 ? 250 : 0));
    expect(value).toBe("AAAAAAAAAAAA");
  });
});
