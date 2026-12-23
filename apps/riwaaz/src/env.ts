import type { SecretValue } from "./lib/secrets";

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      ASSETS: Fetcher;
      BETTER_AUTH_URL: string;
      BETTER_AUTH_SECRET: SecretValue;
    }
  }
}

export type Env = Cloudflare.Env;
