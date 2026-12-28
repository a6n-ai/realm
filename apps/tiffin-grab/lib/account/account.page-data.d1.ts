import { googleSignInEnabled } from "@foundry/auth";
import type { RoleValue } from "@foundry/commons";
import { sectionFromSlug, sectionsForRole } from "@/components/customer/account/sections.config";
import type { Db } from "@/db/d1/client";
import { hasGoogleLinked } from "@/lib/auth/google-link.d1";
import { dropOffCatalog } from "@/lib/catalog/drop-off";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { toClientCatalog } from "@/lib/catalog/types";
import { dropOffsFor } from "@/lib/deliveries/address-drop-off.service.d1";
import { currentModeD1 } from "@/lib/mode/current-mode.d1";
import { listSavedCards } from "@/lib/payments/payment-stripe.d1";
import { stripeRuntime } from "@/lib/payments/stripe.d1";
import { isCustomerRole } from "@/lib/roles";
import { addressScopeFor, createAddressServiceD1 } from "@/lib/services/addresses.service.d1";
import { hasPin } from "@/lib/services/users.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { accountWhatsApp } from "@/lib/whatsapp-service/customer.d1";
import { shapeAccount } from "./account.shape";

type User = Parameters<typeof shapeAccount>[0]["user"] & { id: string };

/** The account page of the signed-in user. `orgId` is the client the front door resolved, or null. */
export async function accountPageDataD1(db: Db, user: User, role: RoleValue, section: string | undefined, orgId: string | null) {
  const cardsOn = (await stripeRuntime()) != null;
  const active = sectionFromSlug(section, sectionsForRole(role, { cards: cardsOn }));
  const onAddresses = active?.key === "address";
  const addresses = onAddresses ? await createAddressServiceD1(db, { zoneFor: async () => null }).list(await addressScopeFor(db, user.id, orgId)) : [];
  const [dropOffs, catalog] = onAddresses
    ? await Promise.all([dropOffsFor(db, addresses.map((a) => a.publicId)), getAppSettingsD1(db).then((s) => loadCatalogSnapshotCachedD1(db, s, orgId))])
    : [{}, null];
  const cards = active?.key === "payment-methods" ? await listSavedCards(user.id) : [];
  const google = active?.key === "security" && googleSignInEnabled() ? { connected: await hasGoogleLinked(db, user.id) } : null;
  const whatsapp = active?.key === "contact" && isCustomerRole(role) ? await accountWhatsApp(db, user.id, () => currentModeD1(db, user.id)) : null;
  const dropOff = catalog ? dropOffCatalog(toClientCatalog(catalog).deliveryCharges, catalog.waivers) : undefined;
  return shapeAccount({ role, activeKey: active?.key ?? null, addresses, cardsOn, cards, dropOff, dropOffs, user, hasPin: await hasPin(db, user.id), google, whatsapp });
}

export type AccountPageData = Awaited<ReturnType<typeof accountPageDataD1>>;
