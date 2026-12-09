type Env = Record<string, string | undefined>;

// The Next build inlined NEXT_PUBLIC_*; the browser has no process.env, so the Vite config inlines them. A build without a site
// url would bake in the xplorers.life fallback as every canonical and og:url. An empty auth url means same-origin.
export function resolvePublicEnv(env: Env, command: "build" | "serve") {
  const siteUrl = env.NEXT_PUBLIC_SITE_URL ?? (command === "build" ? undefined : "http://localhost:3002");
  if (!siteUrl) throw new Error("NEXT_PUBLIC_SITE_URL is required for vite build (deploy-worker.yml sets it from site-url)");
  const authUrl = env.NEXT_PUBLIC_BETTER_AUTH_URL ?? (command === "build" ? "" : siteUrl);
  return { siteUrl, authUrl };
}

// createBuilder re-runs the config function per environment after a plugin has loaded .env.local into process.env. Pinning
// the values into process.env on the first run makes a build take them from the real environment only (loaders never
// override a variable that exists, even an empty one), so a laptop's localhost auth url is not baked into the bundles.
export function pinPublicEnv(env: Env, command: "build" | "serve") {
  const resolved = resolvePublicEnv(env, command);
  if (command === "build") {
    env.NEXT_PUBLIC_SITE_URL = resolved.siteUrl;
    env.NEXT_PUBLIC_BETTER_AUTH_URL = resolved.authUrl;
  }
  return resolved;
}
