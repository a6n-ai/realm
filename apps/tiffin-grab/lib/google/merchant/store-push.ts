import { ValidationError } from "@foundry/commons";
import type { ReturnPolicy, ShippingSettings } from "./api";
import { businessInfoBody, returnPolicyBody, shippingBody, type StoreValues } from "./store-settings";
import { merchantClient, NOT_LIVE, type SyncDeps } from "./sync";

export type StoreDeps = Pick<SyncDeps, "merchant" | "token" | "canPublish" | "api">;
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

export async function pushWebsite(deps: StoreDeps, v: StoreValues): Promise<void> {
  const { accountId, api } = await connected(deps);
  await api.updateHomepage(accountId, v.homepageUri);
  await done(deps, "website");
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
