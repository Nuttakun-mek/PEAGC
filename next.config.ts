import type { NextConfig } from "next";

import { SCRIPT_POLICY_HEADER, scriptPolicy } from "./src/lib/security/script-policy";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  // The local E2E run builds into its own folder (PEAGC_DIST_DIR=.next-e2e) with local Supabase
  // keys, so it never overwrites the normal .next build.
  distDir: process.env.PEAGC_DIST_DIR || ".next",
  // That E2E build uses its own tsconfig (so tsconfig.json is never rewritten) and skips the type
  // check, which `npm run typecheck` and the normal build already do.
  ...(process.env.PEAGC_DIST_DIR ? { typescript: { ignoreBuildErrors: true, tsconfigPath: "tsconfig.e2e.json" } } : {}),
  // The share images of an event and of its sign-up link read the Sarabun fonts and the crest from
  // disk at request time; make sure Vercel bundles them with those functions.
  outputFileTracingIncludes: Object.fromEntries(
    ["/apply/**", "/events/**"].map((route) => [route, ["./src/app/fonts/Sarabun-Regular.ttf", "./src/app/fonts/Sarabun-SemiBold.ttf", "./public/brand/peagc-crest-256.png"]]),
  ),
  // Browser hardening on every response. Which scripts may run is a policy of its own, report-only for
  // now (src/lib/security/script-policy.ts, set per page by src/proxy.ts); form-action is left open
  // because OAuth sign-in redirects a form post to the provider.
  async headers() {
    return [
      {
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Slip and scorecard photos may use the camera; nothing needs the rest.
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
        ],
        source: "/:path*",
      },
      // The sign-up pages do not go through the proxy, so they get the policy without a nonce.
      ...["/enroll/:path*", "/half-half-69/:path*"].map((source) => ({ headers: [{ key: SCRIPT_POLICY_HEADER, value: scriptPolicy() }], source })),
      {
        // The push service worker: always the latest copy, and it may load nothing but itself.
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
        source: "/sw.js",
      },
    ];
  },
  // The sign-up admin moved from /admin/half-half-69 to /admin/enroll; keep old bookmarks working.
  async redirects() {
    return [
      { destination: "/admin/enroll", permanent: false, source: "/admin/half-half-69" },
      { destination: "/admin/enroll/:path*", permanent: false, source: "/admin/half-half-69/:path*" },
    ];
  },
  experimental: {
    serverActions: {
      // Default is 1 MB, which rejects most phone photos. Payment slips allow 8 MB and
      // scorecard photos 10 MB; leave headroom for multipart overhead.
      bodySizeLimit: "12mb",
    },
  },
};

export default nextConfig;
