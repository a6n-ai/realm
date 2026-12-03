import { ValidationError } from "@foundry/commons";
import type { ReturnPolicy, ShippingSettings } from "./api";
import { businessInfoBody, returnPolicyBody, shippingBody, type StoreValues } from "./store-settings";
import { exclusive, merchantClient, NOT_LIVE, syncLogger, type SyncDeps } from "./sync";

export type StoreDeps = Pick<SyncDeps, "merchant" | "token" | "canPublish" | "api" | "lock">;
export type PushArea = "website" | "returnPolicy" | "businessInfo" | "shipping";

async function connected(deps: StoreDeps) {
  const cfg = await deps.merchant.get();
  if (!cfg.installed || !cfg.accountId) throw new ValidationError("Connect Merchant Center first");
  if (!deps.canPublish()) throw new ValidationError(NOT_LIVE);
  return { accountId: cfg.accountId, api: await merchantClient(deps) };
}

async function done(deps: StoreDeps, area: PushArea) {
  const { pushedAt } = await deps.merchant.get();
  await deps.merchant.update({ pushedAt: { ...pushedAt, [area]: Date.now() } });
}

const sameSite = (a: string, b: string) => a.trim().toLowerCase().replace(/\/+$/, "") === b.trim().toLowerCase().replace(/\/+$/, "");

/**
 * Google unclaims a website whenever its address is rewritten, so an address it already has is left alone (and only
 * claimed if it lost the claim), and a changed one is claimed again straight after.
 */
export async function pushWebsite(deps: StoreDeps, v: StoreValues): Promise<"unchanged" | "claimed" | "updated"> {
  const { accountId, api } = await connected(deps);
  // Not being able to read it is no reason to skip sending it.
  let current: Awaited<ReturnType<typeof api.homepage>> | null = null;
  try {
    current = await api.homepage(accountId);
  } catch {
    current = null;
  }
  const claim = async () => {
    try {
      await api.claimHomepage(accountId);
    } catch (e) {
      throw new ValidationError(`The website address is set in Merchant Center but could not be claimed: ${e instanceof Error ? e.message : "Google refused it"}. Press Claim website under What Google says.`);
    }
  };
  if (current?.uri && sameSite(current.uri, v.homepageUri)) {
    if (current.claimed) return "unchanged";
    await claim();
    await done(deps, "website");
    return "claimed";
  }
  await api.updateHomepage(accountId, v.homepageUri);
  await claim();
  await done(deps, "website");
  return "updated";
}

export async function pushBusinessInfo(deps: StoreDeps, v: StoreValues): Promise<void> {
  const { accountId, api } = await connected(deps);
  const { body, mask } = businessInfoBody(v);
  await api.updateBusinessInfo(accountId, body, mask);
  await done(deps, "businessInfo");
}

// A policy without a label is the country's default: there can be only one, so that is the one a push replaces.
const isCanadaDefault = (p: ReturnPolicy) => (p.countries ?? []).includes("CA") && !p.label;

/** The Canadian default return policy Merchant Center has now, shown before a push replaces it. */
export async function currentReturnPolicies(deps: StoreDeps): Promise<ReturnPolicy[]> {
  const { accountId, api } = await connected(deps);
  return (await api.returnPolicies(accountId)).filter(isCanadaDefault);
}

export async function pushReturnPolicy(deps: StoreDeps, v: StoreValues): Promise<void> {
  const { accountId, api } = await connected(deps);
  const old = (await api.returnPolicies(accountId)).filter(isCanadaDefault);
  for (const policy of old) if (policy.name) await api.deleteReturnPolicy(policy.name);
  try {
    await api.createReturnPolicy(accountId, returnPolicyBody(v));
  } catch (e) {
    const why = e instanceof Error ? e.message : "Google refused it";
    throw new ValidationError(old.length > 0 ? `The old return policy was removed, but the new one was not saved: ${why}. Push it again.` : why);
  }
  await done(deps, "returnPolicy");
}

/** The shipping setup Merchant Center has now, with the etag a later push must present. */
export async function currentShipping(deps: StoreDeps): Promise<ShippingSettings> {
  const { accountId, api } = await connected(deps);
  return api.shippingSettings(accountId);
}

/** Replaces the whole shipping setup, but only if it is still the one the admin was shown (`ctx.etag`). */
export async function pushShipping(deps: StoreDeps, v: StoreValues, ctx: { currency: string; cutoffHour: number; timezone: string; etag: string }): Promise<void> {
  const { accountId, api } = await connected(deps);
  const now = await api.shippingSettings(accountId);
  if (now.etag !== ctx.etag) throw new ValidationError("The shipping settings changed in Merchant Center since you looked. Review them again.");
  await api.insertShipping(accountId, shippingBody(v, ctx));
  await done(deps, "shipping");
}

/**
 * Sends every store setting to Merchant Center in turn (website, return policy, customer service and address, delivery),
 * writing the same log and progress the product sync does. One part refused does not stop the rest.
 */
export async function syncStore(deps: StoreDeps, v: StoreValues, ctx: { currency: string; cutoffHour: number; timezone: string }): Promise<{ sent: number; failed: number; error: string | null }> {
  await connected(deps);
  const steps: [string, () => Promise<string | void>][] = [
    ["website", async () => {
      const outcome = await pushWebsite(deps, v);
      return outcome === "unchanged" ? "Website already set and claimed" : outcome === "claimed" ? "Claimed the website" : undefined;
    }],
    ["return policy", () => pushReturnPolicy(deps, v)],
    ["customer service and address", () => pushBusinessInfo(deps, v)],
    ["delivery", async () => pushShipping(deps, v, { ...ctx, etag: (await currentShipping(deps)).etag ?? "" })],
  ];
  const result = { sent: 0, failed: 0, error: null as string | null };
  return exclusive(deps, async () => {
    await deps.merchant.update({ syncStartedAt: Date.now(), syncLog: [] });
    const log = syncLogger(deps);
    try {
      for (const [i, [label, run]] of steps.entries()) {
        try {
          const note = await run();
          result.sent++;
          await log(`${note ?? `Sent ${label}`} (${i + 1}/${steps.length})`);
        } catch (e) {
          const why = e instanceof Error ? e.message : "Google refused it";
          result.failed++;
          result.error ??= why;
          await log(`Failed ${label} (${i + 1}/${steps.length}): ${why}`);
        }
      }
      await log(`Done: ${result.sent} of ${steps.length} sent${result.failed ? ", with errors" : ""}`);
    } finally {
      await deps.merchant.update({ syncStartedAt: null }).catch(() => {});
    }
    return result;
  });
}
