import { loadCheckoutProps } from "@/lib/checkout/load-props";
import { myRenewalWindows, mySubscriptionsSummary } from "@/lib/deliveries/customer-deliveries.service";
import { loadHealthFormInputs } from "@/lib/health-form/inputs";
import { renewForm } from "@/lib/health-form/renew-form";
import { openModes } from "@/lib/mode/open-modes";
import { findUnpaidRenewalForOwner, loadPriorSelections, loadQuickRenewForCustomer } from "@/lib/renewals/quick-renew.service";
import { loadBuilderInputs } from "@/lib/wizard/builder-inputs";
import { renewWith } from "./renew-core";

export type { RenewParams } from "./renew-core";

/** The signed-in customer's renewal page. `userId` must be the session's: checkout props are read for the session. */
export const renewPageData = renewWith({
  renewForm,
  findUnpaidRenewalForOwner,
  loadHealthFormInputs,
  loadQuickRenewForCustomer: (userId, orgId, mode) => loadQuickRenewForCustomer(userId, orgId, mode),
  loadCheckoutProps,
  openModes,
  loadPriorSelections,
  myRenewalWindows: (userId, categories) => myRenewalWindows(userId, categories),
  mySubscriptionsSummary,
  loadBuilderInputs,
});
