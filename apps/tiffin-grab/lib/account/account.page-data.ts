import { googleSignInEnabled } from "@foundry/auth";
import type { RoleValue } from "@foundry/commons";
import { sectionFromSlug, sectionsForRole } from "@/components/customer/account/sections.config";
import { hasGoogleLinked } from "@/lib/auth/google-link";
import { dropOffCatalog } from "@/lib/catalog/drop-off";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { toClientCatalog } from "@/lib/catalog/types";
import { dropOffsFor } from "@/lib/deliveries/address-drop-off.service";
import { listSavedCards } from "@/lib/payments/payment-stripe";
import { stripeRuntime } from "@/lib/payments/stripe";
import { addressScopeFor, addressService } from "@/lib/services/addresses.service";
import type { usersService } from "@/lib/services/users.service";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

type User = Awaited<ReturnType<typeof usersService.read>>;

/** The account page of the session user. Each section's data is read only while that section is open. */
export async function accountPageData(user: User, role: RoleValue, section: string | undefined) {
  const cardsOn = (await stripeRuntime()) != null;
  const active = sectionFromSlug(section, sectionsForRole(role, { cards: cardsOn }));
  const onAddresses = active?.key === "address";
  const addresses = onAddresses ? await addressService.list(await addressScopeFor(user.publicId)) : [];
  const [dropOffs, catalog] = onAddresses
    ? await Promise.all([dropOffsFor(addresses.map((a) => a.publicId)), loadCatalogSnapshot(await resolveRequestOrg())])
    : [{}, null];
  const cards = active?.key === "payment-methods" ? await listSavedCards(user.publicId) : [];
  const google = active?.key === "security" && googleSignInEnabled() ? { connected: await hasGoogleLinked(user.publicId) } : null;
  const dropOff = catalog ? dropOffCatalog(toClientCatalog(catalog).deliveryCharges, catalog.waivers) : undefined;
  return {
    role,
    // The section itself carries its icon component, which cannot cross to the browser.
    activeKey: active?.key ?? null,
    addresses,
    cardsOn,
    cards,
    dropOff,
    dropOffs,
    user: {
      name: user.name ?? null,
      email: user.email ?? "",
      phone: user.phone ?? null,
      image: user.image ?? null,
      username: user.displayUsername ?? user.username ?? null,
      emailVerified: user.emailVerified ?? false,
      phoneVerified: user.phoneVerified ?? false,
      addressLine: user.addressLine ?? "",
      addressUnit: user.addressUnit ?? "",
      city: user.city ?? "",
      postalCode: user.postalCode ?? "",
      province: user.province ?? "",
      dietaryNotes: user.dietaryNotes ?? "",
      allergens: (user.allergens ?? "").split(",").map((s: string) => s.trim()).filter(Boolean),
      notifyEmail: user.notifyEmail ?? true,
      notifySms: user.notifySms ?? false,
      hasPin: Boolean(user.pinHash),
    },
    google,
  };
}

export type AccountPageData = Awaited<ReturnType<typeof accountPageData>>;
