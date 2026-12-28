import type { RelayRpcLike } from "./lib/mail/mailer";
import type { OutboxMessage } from "./lib/notify/flush";
import type { SecretValue } from "./lib/secrets";

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      RELAY: Fetcher & RelayRpcLike;
      // Caravan (delivery planning) finds each address for the delivery map. Unbound in tests.
      CARAVAN?: Fetcher;
      ASSETS: Fetcher;
      // Wakes the outbox sender for retries. Unbound in dev and tests: the cron alone sends there.
      OUTBOX?: Queue<OutboxMessage>;
      BETTER_AUTH_URL: string;
      PUBLIC_URL: string;
      BETTER_AUTH_SECRET: SecretValue;
      RELAY_API_KEY?: SecretValue;
      TURNSTILE_SECRET_KEY?: SecretValue;
      TURNSTILE_SITE_KEY?: string;
      // 32 bytes, base64: seals each kitchen's Stripe keys in integrations_config.
      INTEGRATIONS_ENCRYPTION_KEY?: SecretValue;
      MAILER?: string;
      // Live updates for support chat. Unset in dev and tests.
      REALTIME_URL?: string;
      REALTIME_SECRET?: SecretValue;
      // Support chat attachments and uploaded pictures (keys under public/ are open, the rest need staff; src/routes/api/files).
      FILES: R2Bucket;
      // Shared cache for reads that staff change rarely (src/lib/cache.ts). Misses and failures fall back to D1.
      CACHE: KVNamespace;
    }
  }
}

export type Env = Cloudflare.Env;
