import "server-only";

/**
 * Cloudflare Turnstile check for the confirm button. Needs both keys:
 *   NEXT_PUBLIC_HH69_TURNSTILE_SITE_KEY (widget) and HH69_TURNSTILE_SECRET_KEY (this check).
 * Without them (UAT) the check is skipped and a warning is logged once per server instance —
 * never require a token the page could not have produced.
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Must match the `action` the widget renders with (public-turnstile.tsx). */
const HH69_TURNSTILE_ACTION = "hh69-confirm";

let warnedUnconfigured = false;

export function hh69TurnstileSiteKey(): string | null {
  return process.env.NEXT_PUBLIC_HH69_TURNSTILE_SITE_KEY?.trim() || null;
}

export type Hh69TurnstileVerdict = "ok" | "skipped" | "failed" | "unavailable";

export async function hh69VerifyTurnstile(token: string, remoteIp: string | null): Promise<Hh69TurnstileVerdict> {
  const secret = process.env.HH69_TURNSTILE_SECRET_KEY?.trim();
  if (!secret || !hh69TurnstileSiteKey()) {
    if (!warnedUnconfigured) {
      warnedUnconfigured = true;
      console.warn("[hh69] Turnstile is not configured (HH69_TURNSTILE_SECRET_KEY / NEXT_PUBLIC_HH69_TURNSTILE_SITE_KEY): bot check skipped.");
    }
    return "skipped";
  }
  if (!token) return "failed";

  const body = new URLSearchParams({ response: token, secret });
  if (remoteIp) body.set("remoteip", remoteIp);

  try {
    const response = await fetch(SITEVERIFY_URL, { body, cache: "no-store", method: "POST", signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      console.error("[hh69] Turnstile siteverify HTTP", response.status);
      return "unavailable";
    }
    const result = (await response.json()) as { action?: string; "error-codes"?: string[]; success?: boolean };
    // The widget on /half-half-69 renders with action "hh69-confirm"; a token minted elsewhere does not count.
    if (result.success) return !result.action || result.action === HH69_TURNSTILE_ACTION ? "ok" : "failed";
    const codes = result["error-codes"] ?? [];
    // Our own key problems are not the applicant's fault: report them as a server error.
    if (codes.some((code) => code === "missing-input-secret" || code === "invalid-input-secret" || code === "internal-error")) {
      console.error("[hh69] Turnstile siteverify:", codes.join(", "));
      return "unavailable";
    }
    return "failed";
  } catch (error) {
    console.error("[hh69] Turnstile siteverify failed:", error instanceof Error ? error.message : error);
    return "unavailable";
  }
}

/** First address of x-forwarded-for (the client), as Cloudflare recommends for `remoteip`. */
export function hh69ClientIp(forwardedFor: string | null, realIp: string | null): string | null {
  const first = forwardedFor?.split(",")[0]?.trim();
  return first || realIp?.trim() || null;
}
