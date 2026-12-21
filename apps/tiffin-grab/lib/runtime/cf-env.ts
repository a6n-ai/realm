import { getCloudflareContext } from "@/lib/runtime/cloudflare-context";
import type { R2BucketLike } from "@foundry/storage";

export type Images = {
  input(stream: ReadableStream): {
    transform(o: { blur: number }): {
      draw(overlay: unknown, o: { opacity: number; repeat: boolean }): {
        output(o: { format: "image/webp" }): Promise<{ response(): Response }>;
      };
    };
  };
};

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts: { prefix: string; cursor?: string }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}

export type MapsBucket = {
  get(key: string, opts?: { range: { offset: number; length: number } }): Promise<{ etag: string; arrayBuffer(): Promise<ArrayBuffer> } | null>;
};

type Workflow = { create(o: { id: string; params: { at: number } }): Promise<unknown> };

/** Bindings declared in wrangler.jsonc. Read per call: Workers bind env per request, never hold it. */
export type CfEnv = {
  CACHE: KvLike;
  FILES?: R2BucketLike;
  MAPS?: MapsBucket;
  OUTBOX: { send(m: { at: number }): Promise<void> };
  ASSETS: { fetch(r: Request | URL): Promise<Response> };
  IMAGES: Images & { input(stream: ReadableStream): unknown };
  CAMPAIGN_WAKE: Workflow;
  SITE_REFRESH_WAKE: Workflow;
  MEAL_FILL_WAKE: Workflow;
  COMPLETE_PLANS_WAKE: Workflow;
  RENEWAL_REMINDERS_WAKE: Workflow;
  RELAY?: Record<string, (...args: unknown[]) => Promise<unknown>>;
  /** Worker secret, not a wrangler binding. */
  RELAY_API_KEY?: string;
  /** Worker secret for HealthGrab's own Relay workspace. */
  RELAY_API_KEY_HEALTH?: string;
  CARAVAN?: Record<string, (...args: unknown[]) => Promise<unknown>>;
  /** Worker secret, not a wrangler binding. */
  CARAVAN_API_KEY?: string;
  /** Plain variable: "off" (or unset), "health" or "all". Which brands build and send campaigns in Relay. */
  CAMPAIGNS_ON_RELAY?: string;
};

export const cfEnv = (): CfEnv => getCloudflareContext().env as unknown as CfEnv;
