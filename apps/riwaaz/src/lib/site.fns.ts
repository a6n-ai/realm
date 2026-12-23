import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";

// The storefront is the app host without its "app." prefix. A bare host (local dev) has none, so it stays as it is.
export const publicUrlOf = (appUrl: string) => {
  const url = new URL(appUrl);
  url.hostname = url.hostname.replace(/^app\./, "");
  return url.origin;
};

export const getSiteUrls = createServerFn({ method: "GET" }).handler(() => ({ publicUrl: publicUrlOf(env.BETTER_AUTH_URL), appUrl: env.BETTER_AUTH_URL }));
