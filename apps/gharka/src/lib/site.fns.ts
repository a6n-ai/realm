import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";

export const getSiteUrls = createServerFn({ method: "GET" }).handler(() => ({
  publicUrl: env.PUBLIC_URL,
  appUrl: env.BETTER_AUTH_URL,
}));
