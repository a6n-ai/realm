import type { Db } from "@/db/d1/client";
import { loadCheckoutProps } from "@/lib/wire/checkout.d1";
import { myRenewalWindows, mySubscriptionsSummary } from "@/lib/deliveries/customer-deliveries.service.d1";
import { loadHealthFormInputsD1, loadSectionInputsD1 } from "@/lib/health-form/inputs.d1";
import { formKind } from "@/lib/health-form/meal-form";
import { currentModeD1 } from "@/lib/mode/current-mode.d1";
import { openModesD1 } from "@/lib/mode/open-modes.d1";
import { findUnpaidRenewalForOwner, loadPriorSelections, loadQuickRenewForCustomer } from "@/lib/renewals/quick-renew.service.d1";
import { loadBuilderInputsD1 } from "@/lib/wizard/builder-inputs.d1";
import { quickRenewDepsD1 } from "./effects.d1";
import { renewWith } from "./renew-core";

export type { RenewParams } from "./renew-core";

/** The signed-in customer's renewal page. `userId` must be the session's: checkout props are read for the session. */
export const renewPageDataD1 = (db: Db) =>
  renewWith<string>({
    renewForm: async (userId) => {
      const mode = await currentModeD1(db, userId);
      return { mode, kind: formKind(mode) };
    },
    findUnpaidRenewalForOwner: (userId) => findUnpaidRenewalForOwner(db, userId),
    loadHealthFormInputs: loadHealthFormInputsD1(db),
    loadSectionInputs: loadSectionInputsD1(db),
    loadQuickRenewForCustomer: (userId, orgId, mode) => loadQuickRenewForCustomer(db, userId, orgId, mode, quickRenewDepsD1(db)),
    loadCheckoutProps,
    openModes: (orgId) => openModesD1(db, orgId),
    loadPriorSelections: (userId, client, mode) => loadPriorSelections(db, userId, client, mode),
    myRenewalWindows: (userId, categories) => myRenewalWindows(db, userId, categories),
    mySubscriptionsSummary: (userId) => mySubscriptionsSummary(db, userId),
    loadBuilderInputs: (orgId) => loadBuilderInputsD1(db, orgId),
  });
