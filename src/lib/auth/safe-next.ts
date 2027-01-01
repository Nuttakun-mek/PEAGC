/** Stands in for the site's own address while a path is checked; nothing is ever loaded from it. */
const OWN_SITE = "http://own-site.invalid";

/**
 * Where to go after signing in, as asked by a link (`?next=`) or a form: a page of this site, else
 * `fallback`. The address is read the way a browser reads it, because its first letters mislead:
 * a browser takes "\" for "/" and skips tabs and line breaks, so "/\other.example" is another site,
 * and "/.//other.example" turns into "//other.example" once its dots are resolved.
 */
export function safeNextPath(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !value.startsWith("/") || !URL.canParse(value, OWN_SITE)) return fallback;

  const { hash, origin, pathname, search } = new URL(value, OWN_SITE);
  return origin === OWN_SITE && !pathname.startsWith("//") ? `${pathname}${search}${hash}` : fallback;
}
