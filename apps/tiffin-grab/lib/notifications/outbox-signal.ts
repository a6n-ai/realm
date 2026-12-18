import { runInBackground } from "@foundry/cloud/background";
import { cfEnv } from "@/lib/runtime/cf-env";
import { emailViaRelay } from "@/lib/runtime/env";
import { createLogger } from "@foundry/commons/logger";
import { isWorkers } from "@foundry/commons/runtime/platform";

const log = createLogger("outbox-signal");

/**
 * Call after the enqueuing transaction commits, or the consumer drains before the rows exist. A lost signal only delays
 * mail until the next one. No-op off Workers.
 */
export async function signalOutbox(): Promise<void> {
  if (!isWorkers()) return;
  // Fast path: hand due relay_outbox rows to Relay now, after the response. The claim is SKIP LOCKED with a lease
  // and Relay dedupes on idempotencyKey, so a race with the tick sends once; anything left waits for the tick.
  if (emailViaRelay()) {
    runInBackground(async () => (await import("@/lib/wire/relay-runtime.d1")).forwardRelayOutbox(), "relay fast path");
  }
  try {
    await cfEnv().OUTBOX.send({ at: Date.now() });
  } catch (err) {
    log.warn({ err }, "outbox signal failed");
  }
}
