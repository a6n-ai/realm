import { createLogger } from "@foundry/commons/logger";
import type { Db } from "@/db/d1/client";
import { addonPaymentsToResume, settleAddonPayment } from "@/lib/orders/addon-settle.d1";
import type { SettleDeps } from "./d1-seams";
import { paymentsMissingEffects } from "./settle.d1";
import { VERIFY_STEPS, verifyPayment } from "./verify.d1";

const log = createLogger("payment-repair");

/**
 * Sweep for captured card payments whose follow-on steps never finished (the worker died after the capture batch).
 * Re-runs the same settle the webhook runs; done-markers make a finished step a no-op. Sequential, and one payment's
 * failure is logged and skipped so it cannot block the rest or fail the cron.
 */
export async function repairPaymentEffects(db: Db, deps: SettleDeps): Promise<{ resumed: string[]; failed: string[] }> {
  const resumed: string[] = [];
  const failed: string[] = [];
  const run = async (id: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      resumed.push(id);
    } catch (e) {
      failed.push(id);
      log.error({ paymentId: id, err: e }, "payment repair failed");
    }
  };
  for (const id of await paymentsMissingEffects(db, VERIFY_STEPS)) await run(id, () => verifyPayment(db, id, deps.verify, { fromProvider: true }));
  for (const id of await addonPaymentsToResume(db)) await run(id, () => settleAddonPayment(db, id, deps.addon, { providerEventId: null }));
  return { resumed, failed };
}
