import type { RelayRpcLike } from "./lib/mail/mailer";
import type { SecretValue } from "./lib/secrets";

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      RELAY: Fetcher & RelayRpcLike;
      ASSETS: Fetcher;
      BETTER_AUTH_URL: string;
      PUBLIC_URL: string;
      BETTER_AUTH_SECRET: SecretValue;
      RELAY_API_KEY?: SecretValue;
      TURNSTILE_SECRET_KEY?: SecretValue;
      TURNSTILE_SITE_KEY?: string;
      // 32 bytes, base64: seals each kitchen's Stripe keys in integrations_config.
      INTEGRATIONS_ENCRYPTION_KEY?: SecretValue;
      MAILER?: string;
    }
  }
}

export type Env = Cloudflare.Env;
