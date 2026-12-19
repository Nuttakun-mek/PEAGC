/**
 * Turns Supabase Auth answers into the `/login` status keys the login page explains.
 * Kept free of Next/Supabase imports so the rules can be unit-tested.
 */

type AuthErrorLike = { code?: string | null; message?: string | null; status?: number | null } | null | undefined;

type SignUpData = {
  session: unknown;
  user: { identities?: unknown[] | null } | null;
};

export type SignUpStatus = "signed-in" | "confirm-email" | "email-in-use" | "rate-limited" | "signup-failed";

export function isAuthRateLimited(error: AuthErrorLike) {
  return (
    error?.status === 429 ||
    error?.code === "over_email_send_rate_limit" ||
    error?.code === "over_request_rate_limit"
  );
}

export function signUpStatus(data: SignUpData | null | undefined, error: AuthErrorLike): SignUpStatus {
  if (error) {
    if (isAuthRateLimited(error)) return "rate-limited";
    if (
      error.code === "user_already_exists" ||
      error.code === "email_exists" ||
      /already/i.test(error.message ?? "")
    ) {
      return "email-in-use";
    }
    return "signup-failed";
  }

  const user = data?.user;
  if (!user) return "signup-failed";

  // With email confirmation on, Supabase answers an address that already has a confirmed account
  // with a look-alike user that has no identities (and sends no e-mail) instead of an error.
  if (Array.isArray(user.identities) && user.identities.length === 0) return "email-in-use";

  // No session means the project requires the address to be confirmed before the first sign-in.
  return data?.session ? "signed-in" : "confirm-email";
}

/** `/login?error=` key for a failed password sign-in. */
export function signInErrorStatus(error: AuthErrorLike) {
  if (error?.code === "email_not_confirmed") return "email-not-confirmed";
  if (isAuthRateLimited(error)) return "rate-limited";
  return "invalid-credentials";
}
