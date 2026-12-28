import type { RoleValue } from "@foundry/commons";

type AccountUser = {
  name: string | null; email: string | null; phone: string | null; image: string | null; displayUsername: string | null; username: string | null;
  emailVerified: boolean | null; phoneVerified: boolean | null; addressLine: string | null; addressUnit: string | null; city: string | null;
  postalCode: string | null; province: string | null; dietaryNotes: string | null; allergens: string | null; notifyEmail: boolean | null;
  notifySms: boolean | null;
};

export function shapeAccount<A, C, D, K>(i: { role: RoleValue; activeKey: string | null; addresses: A[]; cardsOn: boolean; cards: C[]; dropOff: D | undefined; dropOffs: K; user: AccountUser; hasPin: boolean; google: { connected: boolean } | null; whatsapp: { href: string | null; connected: boolean } | null }) {
  const { user, role } = i;
  return {
    role,
    // The section itself carries its icon component, which cannot cross to the browser.
    activeKey: i.activeKey,
    addresses: i.addresses,
    cardsOn: i.cardsOn,
    cards: i.cards,
    dropOff: i.dropOff,
    dropOffs: i.dropOffs,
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
      hasPin: i.hasPin,
    },
    google: i.google,
    whatsapp: i.whatsapp,
  };
}
