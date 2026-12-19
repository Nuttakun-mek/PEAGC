/**
 * Admin-issued temporary passwords. When a member forgets their password, a club manager sets a
 * temporary one (shown once to the manager to pass on) and flags the account; until the member
 * picks a new password, every page sends them to the change-password screen.
 *
 * The flag lives in the user's app_metadata, which only the service role can write and which is
 * carried in the session JWT, so the proxy can check it without a database read.
 */

export const MUST_CHANGE_PASSWORD_KEY = "must_change_password";
export const CHANGE_PASSWORD_PATH = "/account/password";

/** Pages a flagged member may still open: the change-password screen and what signing in needs. */
const ALLOWED_PREFIXES = ["/account/password", "/login", "/auth/", "/api/", "/_next/", "/forgot-password", "/privacy"];

export function mustChangePassword(appMetadata: unknown): boolean {
  return Boolean(appMetadata && typeof appMetadata === "object" && (appMetadata as Record<string, unknown>)[MUST_CHANGE_PASSWORD_KEY] === true);
}

/** Where a request should go instead, or null to let it through. Only page loads (GET) are redirected. */
export function mustChangeRedirect(pathname: string, method: string, flagged: boolean): string | null {
  if (!flagged || method.toUpperCase() !== "GET") return null;
  const allowed = ALLOWED_PREFIXES.some((entry) => {
    const base = entry.replace(/\/$/, "");
    return pathname === base || pathname.startsWith(`${base}/`);
  });
  if (allowed) return null;
  return `${CHANGE_PASSWORD_PATH}?status=must-change`;
}

/** No look-alikes (0/O, 1/l/I) so it can be read out over the phone. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

/** 12 characters, uniformly random (rejection sampling), e.g. "Kp7wQm3xTz9a". */
export function temporaryPassword(randomBytes: (length: number) => Uint8Array = (length) => crypto.getRandomValues(new Uint8Array(length))) {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < 12) {
    for (const byte of randomBytes(16)) {
      if (byte < limit && out.length < 12) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}
