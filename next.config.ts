import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  // The local E2E run builds into its own folder (PEAGC_DIST_DIR=.next-e2e) with local Supabase
  // keys, so it never overwrites the normal .next build.
  distDir: process.env.PEAGC_DIST_DIR || ".next",
  // That E2E build uses its own tsconfig (so tsconfig.json is never rewritten) and skips the type
  // check, which `npm run typecheck` and the normal build already do.
  ...(process.env.PEAGC_DIST_DIR ? { typescript: { ignoreBuildErrors: true, tsconfigPath: "tsconfig.e2e.json" } } : {}),
  // The per-event share image reads the Sarabun fonts and the crest from disk at request time;
  // make sure Vercel bundles them with that function.
  outputFileTracingIncludes: {
    "/events/**": ["./src/app/fonts/Sarabun-Regular.ttf", "./src/app/fonts/Sarabun-SemiBold.ttf", "./public/brand/peagc-crest-256.png"],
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
