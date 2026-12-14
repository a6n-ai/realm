import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { quoteTrialWith, type QuoteTrialFn } from "./quote-core";

export type { TrialQuote } from "./quote-core";

export const quoteTrial: QuoteTrialFn = async (snapshot, selections, startBase) =>
  quoteTrialWith(async (foodCategory) => getTrialSettings(await resolveRequestOrg(), foodCategory), snapshot, selections, startBase);
