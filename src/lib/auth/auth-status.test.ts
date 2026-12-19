import { describe, expect, it } from "vitest";

import { isAuthRateLimited, signInErrorStatus, signUpStatus } from "./auth-status";

const user = { identities: [{ id: "x" }] };

describe("signUpStatus", () => {
  it("signs in straight away when Supabase returns a session", () => {
    expect(signUpStatus({ session: {}, user }, null)).toBe("signed-in");
  });

  it("asks for e-mail confirmation when there is a user but no session", () => {
    expect(signUpStatus({ session: null, user }, null)).toBe("confirm-email");
  });

  it("treats the identity-less look-alike user as an address already in use", () => {
    expect(signUpStatus({ session: null, user: { identities: [] } }, null)).toBe("email-in-use");
  });

  it("maps already-registered errors to email-in-use", () => {
    expect(signUpStatus(null, { code: "user_already_exists", message: "User already registered", status: 422 })).toBe("email-in-use");
    expect(signUpStatus(null, { message: "User already registered" })).toBe("email-in-use");
  });

  it("maps e-mail rate limits to rate-limited", () => {
    expect(signUpStatus(null, { code: "over_email_send_rate_limit", status: 429 })).toBe("rate-limited");
  });

  it("falls back to signup-failed", () => {
    expect(signUpStatus(null, { code: "unexpected_failure", message: "Database error saving new user", status: 500 })).toBe("signup-failed");
    expect(signUpStatus({ session: null, user: null }, null)).toBe("signup-failed");
  });
});

describe("signInErrorStatus", () => {
  it("tells an unconfirmed address apart from a wrong password", () => {
    expect(signInErrorStatus({ code: "email_not_confirmed", message: "Email not confirmed", status: 400 })).toBe("email-not-confirmed");
    expect(signInErrorStatus({ code: "invalid_credentials", message: "Invalid login credentials", status: 400 })).toBe("invalid-credentials");
  });

  it("reports rate limits", () => {
    expect(signInErrorStatus({ code: "over_request_rate_limit", status: 429 })).toBe("rate-limited");
  });

  it("defaults to invalid-credentials when there is no error detail", () => {
    expect(signInErrorStatus(null)).toBe("invalid-credentials");
  });
});

describe("isAuthRateLimited", () => {
  it("recognises 429 without a code", () => {
    expect(isAuthRateLimited({ status: 429 })).toBe(true);
    expect(isAuthRateLimited({ status: 400 })).toBe(false);
  });
});
