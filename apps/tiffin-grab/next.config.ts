import path from "node:path";
import type { NextConfig } from "next";
import publicPages from "./lib/routing/public-pages.json";
import pkg from "./package.json";

const monorepoRoot = path.join(import.meta.dirname, "..", "..");
const sharedPackages = Object.keys(pkg.dependencies).filter((d) => /^@(foundry|relay)\//.test(d));

const nextConfig: NextConfig = {
  // Docker: emit .next/standalone (self-contained server.js + traced node_modules).
  // outputFileTracingRoot must be the monorepo root or workspace deps get missed.
  output: "standalone",
  // CI prerenders against the remote DB; a slow first query sat right at the 60 s default.
  staticPageGenerationTimeout: 180,
  outputFileTracingRoot: monorepoRoot,
  // Read with fs at request time, so the tracer can't see them.
  outputFileTracingIncludes: { "/api/refer-card/[code]": ["./public/refer-card/**"] },
  // Git-hosted @foundry/* ship raw .ts. Workspace links used to be compiled as
  // monorepo source; tarballs under node_modules need transpilePackages or
  // Turbopack reports "Unknown module type" (seen on deploy-tiffin-grab).
  transpilePackages: ["@foundry/commons", "@foundry/database", "@foundry/routes", "@foundry/themes", "@foundry/ui", "@foundry/design-system", "@foundry/crm", "@foundry/realtime", "@foundry/auth", "@foundry/auth-ui", "@foundry/clover", "@foundry/payments", "@foundry/google-reviews", "@foundry/google-analytics", "@foundry/meta-pixel", "@foundry/places", "@foundry/storage", "@foundry/cloud", "@foundry/maps", "@foundry/wallet", "@foundry/shortlinks", "@foundry/discounts", "@foundry/delivery", "@foundry/region-map", "@foundry/address", "@foundry/coupons", "@relay/engine", "@relay/email"],
  turbopack: {
    root: monorepoRoot,
    // maplibre (1.2 MB) is only loaded inside map effects; keep it out of the server bundle.
    resolveAlias: { "maplibre-gl": { browser: "maplibre-gl", default: "./lib/browser-only-stub.ts" } },
  },
  // Dev only: the default bottom-left badge sat on the public dock's Home orb and ate its taps.
  devIndicators: { position: "top-left" },
  allowedDevOrigins: ["127.0.0.1", "*.ngrok-free.app", "*.ngrok.app", "*.ngrok.io", ...(process.env.DEV_TUNNEL_HOST ? [process.env.DEV_TUNNEL_HOST] : [])],
  images: {
    // Default is 14400 (4h), which would re-optimize the same dish photo ~6x/day on a
    // t3.small. Blobs are immutable — a changed photo is a new key, not a new body.
    minimumCacheTTL: 31536000,
    // localPatterns is an ALLOWLIST: any local src outside it 400s. That is deliberate.
    // `search: ""` forbids a query string, which fences next/image to STATIC dish photos:
    // secured files are served as /api/files/<path>?ak=<token> with a per-request token,
    // so there is no fixed value to allow-list and they must stay on plain <img>.
    // Optimizing them would cache one user's token-bearing response under a shared key.
    // /landing/** are the public stock photos promo tiles reuse (lib/landing/promos.ts ownImagePath).
    localPatterns: [{ pathname: "/api/files/**", search: "" }, { pathname: "/landing/**", search: "" }],
    // If FILES_PUBLIC_BASE_URL (see packages/storage's FileSystemService) ever points at a
    // CDN domain, file-storage thumbnail URLs become https://<cdn-domain>/... — outside both
    // lists above. Any next/image usage on file-storage-served images must add that host to
    // remotePatterns (or stay on plain <img>) before that env var is set in prod.
    // Static imports (/_next/static/media/**) are auto-allowed by Next.
  },
  // Public pages carry no private data (the signed-in header and the popup fill in on the client).
  // Browsers revalidate every view (max-age=0 keeps the back/forward cache, which no-store broke);
  // the Worker's page cache (cloudflare/page-cache.js) keeps a copy for 60 s per data center, so a
  // repeat visit skips rendering. Apex only; every deploy purges them.
  // Router-data responses (RSC header) for the same URLs stay private: a shared cache must never
  // hold one, since the cache key ignores the header that changed the response.
  async headers() {
    const cache = publicPages.flatMap((source) => [
      { source, missing: [{ type: "header" as const, key: "rsc" }], headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate, s-maxage=60, stale-while-revalidate=300" }] },
      { source, has: [{ type: "header" as const, key: "rsc" }], headers: [{ key: "Cache-Control", value: "private, no-cache" }] },
    ]);
    // Agent discovery (RFC 8288): the site described for machines, and pages as markdown (proxy.ts serves
    // it on Accept: text/markdown). The public JSON API is advertised through the api-catalog relation (RFC 9727).
    // Cloudflare Early Hints replays only preload/preconnect entries as a 103, so the home hero poster
    // (fixed URL, unlike hashed /_next assets) starts downloading before the Worker answers.
    const heroHints = '</landing/stock/hero-poster-mobile.webp>; rel="preload"; as="image"; type="image/webp"; media="(max-width: 767px)", </landing/stock/hero-poster.webp>; rel="preload"; as="image"; type="image/webp"; media="(min-width: 768px)"';
    const links = [
      { source: "/", headers: [{ key: "Link", value: `</llms.txt>; rel="describedby"; type="text/plain", </pricing.md>; rel="describedby"; type="text/markdown", </>; rel="alternate"; type="text/markdown", </.well-known/api-catalog>; rel="api-catalog", ${heroHints}` }] },
      ...["/pricing", "/faq", "/locations"].map((source) => ({ source, headers: [{ key: "Link", value: `<${source}>; rel="alternate"; type="text/markdown"` }] })),
    ];
    return [...cache, ...links];
  },
  async redirects() {
    const slugs = ["profile", "security", "address", "dietary", "notifications", "contact"];
    return [
      ...slugs.map((s) => ({ source: `/me/${s}`, destination: `/me/account?section=${s}`, permanent: true })),
      // Delivery notes moved onto each saved address.
      { source: "/me/delivery-notes", destination: "/me/account?section=address", permanent: true },
      { source: "/me/usage", destination: "/me/wallet", permanent: true },
      // The dishes page moved from /menu/weekly to /menu (meal sizes folded into /pricing). Exact match:
      // the PDF at /menu/weekly/pdf keeps its path.
      { source: "/menu/weekly", destination: "/menu", permanent: true },
      // Plans folded into Pricing: each diet card there carries its description, rates and "Start with this plan".
      { source: "/plans", destination: "/pricing", permanent: true },
      // A config redirect, not a page: nothing to prerender, so the build never waits on it.
      { source: "/trial", destination: "/me/trial", permanent: false },
      // The old WordPress site's legal URLs, still linked from emails and search results.
      { source: "/terms-and-conditions", destination: "/terms", permanent: true },
      { source: "/privacy-policy", destination: "/privacy", permanent: true },
      { source: "/dashboard/settings/lead-assignment", destination: "/dashboard/settings/owner-assignment", permanent: true },
      // Holidays moved under Settings (admin-only).
      { source: "/dashboard/holidays", destination: "/dashboard/settings/holidays", permanent: true },
      { source: "/dashboard/holidays/:id", destination: "/dashboard/settings/holidays/:id", permanent: true },
      // Section roots open their first tab.
      { source: "/dashboard/wallet", destination: "/dashboard/wallet/ledger", permanent: false },
      { source: "/dashboard/discounts", destination: "/dashboard/discounts/logs", permanent: false },
      { source: "/dashboard/account", destination: "/dashboard/account/profile", permanent: false },
      // Older admin URLs that moved.
      { source: "/dashboard/wallet/coin-rate", destination: "/dashboard/wallet/settings", permanent: true },
      { source: "/dashboard/wallet/payouts", destination: "/dashboard/wallet/give", permanent: true },
      { source: "/dashboard/wallet/groups", destination: "/dashboard/customer-groups", permanent: true },
      { source: "/dashboard/wallet/groups/:id", destination: "/dashboard/customer-groups/:id", permanent: true },
      { source: "/dashboard/users", destination: "/dashboard/organization/members", permanent: true },
      { source: "/dashboard/users/:id", destination: "/dashboard/organization/members/:id", permanent: true },
      { source: "/dashboard/analytics/renewals", destination: "/dashboard/renewals", permanent: true },
      { source: "/dashboard/notifications/events", destination: "/dashboard/settings/email-tracking", permanent: true },
      { source: "/dashboard/dispatch/stale", destination: "/dashboard/dispatch?view=cleanup", permanent: true },
      { source: "/dashboard/dispatch/completions", destination: "/dashboard/dispatch?view=done", permanent: true },
      // Customer support moved out of the CRM shell to /me.
      { source: "/dashboard/support", destination: "/me/support", permanent: true },
      { source: "/dashboard/support/new", destination: "/me/support/new", permanent: true },
      { source: "/dashboard/support/:id", destination: "/me/support/:id", permanent: true },
    ];
  },
  // Cloudflare compresses at the edge (Brotli, checked on tiffingrab.ca) and caches static CSS/JS, so
  // Next gzipping on the single Node event loop is pure CPU cost.
  // NEXT_COMPRESS=1 turns it on for local production runs with no Cloudflare in front (audits,
  // Lighthouse), so they measure compressed bytes the way visitors receive them.
  compress: process.env.NEXT_COMPRESS === "1",
  experimental: {
    // Barrel packages: without this, one named import from @relay/engine/ui pulled
    // the whole email editor (react-email + TipTap + Tailwind compiler, ~2 MB) into
    // every dashboard page via the notification bell.
    optimizePackageImports: ["radix-ui", ...sharedPackages],
    // Reuse a visited dynamic page for 30s on back/forward and repeat clicks
    // instead of a fresh server round trip. Server actions still invalidate it.
    staleTimes: { dynamic: 30 },
    // Uploads go through server actions (payment proof, support photos: up to 4 x 5 MB).
    // Next caps action bodies at 1 MB by default, and proxy.ts buffers bodies only up to
    // 10 MB, so anything bigger was rejected or truncated.
    serverActions: { bodySizeLimit: "25mb", allowedOrigins: ["health.tiffingrab.ca"] },
    proxyClientMaxBodySize: "25mb",
    // forbidden() (the friendly no-access page) is experimental and needs this flag.
    authInterrupts: true,
  },
  // Webpack's client compiler rejects the `node:` scheme. A client page
  // (`@relay/engine` contact-list upload) reaches `@foundry/commons` `generateCode`,
  // which imports `node:crypto`, through a barrel re-export it never calls.
  // Turbopack compiles that graph; webpack does not. The server compiler already
  // understands `node:`. This stub is only for the client build.
  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      const stub = path.join(import.meta.dirname, "lib/webpack/node-crypto-stub.cjs");
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:crypto$/, (resource: { request: string }) => {
        resource.request = stub;
      }));
    }
    return config;
  },
};

export default nextConfig;
