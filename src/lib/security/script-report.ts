/** One line of `script_policy_reports`: what the script policy would have stopped, and where. */
export type ScriptReport = { blocked: string; directive: string; page: string; source: string };

/** Add-ons of the visitor's own browser, not this site. */
const addOn = /^(?:[a-z-]*-)?extension$|^webkit-masked-url$/;

function parseUrl(value: unknown) {
  try {
    return new URL(String(value));
  } catch {
    return null;
  }
}

/** The path without what can be a key or a person: ids, access tokens and numbers. */
const plainPath = (path: string) => path.replace(/[^/]*\d[^/]*/g, (part) => (part.length > 5 ? "…" : part)).slice(0, 120);

/**
 * The browser's report (`report-uri` format) without anything personal, or null when it is not
 * about this site: another host, a browser add-on, or not a report at all.
 */
export function scriptReport(text: string, host: string): ScriptReport | null {
  let body: Record<string, unknown>;
  try {
    body = (JSON.parse(text) as { "csp-report"?: Record<string, unknown> })["csp-report"] ?? {};
  } catch {
    return null;
  }
  const page = parseUrl(body["document-uri"]);
  const directive = String(body["effective-directive"] || body["violated-directive"] || "").split(" ")[0];
  if (page?.host !== host || !/^(?:script|worker)-src(?:-elem|-attr)?$/.test(directive)) return null;

  const what = String(body["blocked-uri"] ?? "");
  const from = parseUrl(body["source-file"]);
  const url = parseUrl(what);
  const scheme = (url?.protocol ?? `${what}:`).slice(0, -1);
  if (addOn.test(scheme) || (from && addOn.test(from.protocol.slice(0, -1)))) return null;
  const blocked = url ? (/^https?$/.test(scheme) ? url.origin : scheme) : what;
  if (!/^[\w:/.-]{1,120}$/.test(blocked)) return null;

  return {
    blocked,
    directive,
    page: plainPath(page.pathname),
    source: from ? `${from.origin === page.origin ? "" : from.origin}${from.pathname}:${Number(body["line-number"]) || 0}`.slice(0, 200) : "",
  };
}
