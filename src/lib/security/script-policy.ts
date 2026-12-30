/**
 * Which scripts a page may run (Content-Security-Policy, script part). Report-only for now: the
 * browser runs everything and tells /api/csp-report what the policy would have stopped. To enforce
 * it, change the header name here to "Content-Security-Policy" once the reports stay empty (the
 * header of next.config.ts with frame-ancestors is separate and both then apply).
 */
export const SCRIPT_POLICY_HEADER = "Content-Security-Policy-Report-Only";

/**
 * With a nonce (every page behind src/proxy.ts): only the scripts Next.js marked for this one
 * request, and what those load. Without (the sign-up pages, which the proxy leaves alone): any
 * script of this site. Workers: the push service worker, and the photo converter (a blob).
 */
export function scriptPolicy(nonce?: string) {
  const scripts = nonce ? `'self' 'nonce-${nonce}' 'strict-dynamic'` : "'self' 'unsafe-inline'";
  // React uses eval for its error messages in development only.
  const development = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return `script-src ${scripts}${development}; worker-src 'self' blob:; report-uri /api/csp-report`;
}

/** Pages only. What a page fetches by itself afterwards (data, pictures, form actions) is under the page's own policy. */
export function isPageRequest(headers: Headers, pathname: string) {
  const destination = headers.get("sec-fetch-dest");
  return (!destination || destination === "document" || destination === "iframe") && !pathname.startsWith("/api/");
}
