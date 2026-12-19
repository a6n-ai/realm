import path from "node:path";
import type { NextConfig } from "next";
import pkg from "./package.json";

const monorepoRoot = path.join(import.meta.dirname, "..", "..");
const sharedPackages = Object.keys(pkg.dependencies).filter((d) => /^@(foundry|relay)\//.test(d));

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: [
    "@foundry/commons",
    "@foundry/coupons",
    "@foundry/wallet",
    "@foundry/friends",
    "@foundry/database",
    "@foundry/routes",
    "@foundry/themes",
    "@foundry/ui",
    "@foundry/design-system",
    "@foundry/realtime",
    "@foundry/crm",
    "@foundry/auth",
    "@foundry/auth-ui",
    "@foundry/storage",
    "@foundry/cloud",
    "@foundry/payments",
    "@relay/email",
    "@relay/engine",
  ],
  turbopack: { root: monorepoRoot },
  allowedDevOrigins: ["*.ngrok-free.app", "*.ngrok.app", "*.ngrok.io"],
  // Cloudflare compresses at the edge, so Next gzipping is pure CPU cost.
  // NEXT_COMPRESS=1 turns it on for local production runs with no Cloudflare in front (audits,
  // Lighthouse), so they measure compressed bytes the way visitors receive them.
  compress: process.env.NEXT_COMPRESS === "1",
  experimental: {
    // Barrel packages: tree-shake their re-exports instead of pulling whole
    // packages into every page that imports one symbol.
    optimizePackageImports: ["radix-ui", ...sharedPackages],
    // Reuse a visited dynamic page for 30s on back/forward and repeat clicks
    // instead of a fresh server round trip. Server actions still invalidate it.
    staleTimes: { dynamic: 30 },
  },
  async redirects() {
    return [
      { source: "/about", destination: "/the-place", permanent: true },
      { source: "/programs", destination: "/whats-on", permanent: true },
      { source: "/events", destination: "/whats-on", permanent: true },
      { source: "/parties", destination: "/birthdays", permanent: true },
    ];
  },
};

export default nextConfig;
