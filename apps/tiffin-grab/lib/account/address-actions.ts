"use server";

import { revalidatePath } from "@/lib/web/cache";
import { requireCustomer } from "@/lib/account/customer.d1";
import { revalidateAccount } from "@/lib/account/revalidate";
import type { AddressInput, SavedAddress } from "@foundry/address";
import { db } from "@/db/d1/client";
import { addressDeps } from "@/lib/wire/deliveries.d1";
import { createValidatedAddressServiceD1, type AddressScope } from "@/lib/services/addresses.service.d1";
import { resolveDropOff, setAddressDropOff } from "@/lib/deliveries/address-drop-off.d1";
import type { DropOffValue } from "@/lib/catalog/drop-off";
import { assertServiceableD1 } from "@/lib/catalog/serviceable.d1";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

// The same deps as the delivery address book, so moving an address finds the zone of the new one and refuses one outside every zone.
const addressService = createValidatedAddressServiceD1(db, addressDeps());
// An address saved here is only checked against the delivery areas; the zone itself is found when an order is placed.
const assertAddressServiceable = (input: AddressInput, orgId: string | null | undefined) =>
  assertServiceableD1(db, { postalCode: input.postalCode, address: [input.addressLine, input.city, input.postalCode].filter(Boolean).join(", ") }, orgId ?? null);
import { runAction, type ActionResult } from "@/lib/actions/action-result";

// Actions return { error } instead of throwing, so "that address is outside every zone" reaches the customer.

async function scope() {
  const user = await requireCustomer();
  return { userId: user.id, orgId: await resolveRequestOrg() } satisfies AddressScope;
}

function refresh() {
  revalidateAccount();
  revalidatePath("/me", "layout");
}

/** `dropOff`: null clears it, undefined leaves it. Checked before the address is written so a bad pick saves nothing. */
export async function createMyAddress(input: AddressInput, dropOff?: DropOffValue | null): Promise<ActionResult<SavedAddress>> {
  return runAction(async () => {
    const s = await scope();
    await resolveDropOff(db, dropOff);
    await assertAddressServiceable(input, s.orgId);
    const { id, ...saved } = await addressService.create(s, input);
    if (dropOff !== undefined) await setAddressDropOff(db, s.userId, id, dropOff);
    refresh();
    return saved;
  });
}

export async function updateSavedAddress(publicId: string, input: AddressInput, dropOff?: DropOffValue | null): Promise<ActionResult<SavedAddress>> {
  return runAction(async () => {
    const s = await scope();
    await resolveDropOff(db, dropOff);
    await assertAddressServiceable(input, s.orgId);
    const saved = await addressService.update(s, publicId, input);
    if (dropOff !== undefined) await setAddressDropOff(db, s.userId, publicId, dropOff);
    refresh();
    return saved;
  });
}

export async function setMyDefaultAddress(publicId: string): Promise<ActionResult> {
  return runAction(async () => {
    await addressService.setDefault(await scope(), publicId);
    refresh();
  });
}

export async function archiveMyAddress(publicId: string): Promise<ActionResult<{ movedToDefault: boolean }>> {
  return runAction(async () => {
    const result = await addressService.archive(await scope(), publicId);
    refresh();
    return result;
  });
}
