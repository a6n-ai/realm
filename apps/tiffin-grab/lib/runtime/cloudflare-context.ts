type Ctx = { waitUntil(promise: Promise<unknown>): void };
export type CloudflareContext = { env: Record<string, unknown>; ctx: Ctx };

// Filled by src/worker-context.ts when the Worker loads. Kept apart so Node (tsx scripts, tests) can import db/client
// without cloudflare:workers, which only workerd has.
let provider: (() => CloudflareContext) | undefined;

export function provideCloudflareContext(fn: () => CloudflareContext): void {
  provider = fn;
}

export function getCloudflareContext(): CloudflareContext {
  if (!provider) throw new Error("getCloudflareContext called outside a Worker");
  return provider();
}
