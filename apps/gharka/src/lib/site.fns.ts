import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";

const fetchSiteUrls = createServerFn({ method: "GET" }).handler(() => ({
  publicUrl: env.PUBLIC_URL,
  appUrl: env.BETTER_AUTH_URL,
}));

// The two urls never change while a build runs, so one answer serves every route: in the browser it is one request per page load, not one per navigation.
let urls: ReturnType<typeof fetchSiteUrls> | undefined;
export const getSiteUrls = () => (urls ??= fetchSiteUrls().catch((err) => {
  urls = undefined;
  throw err;
}));
