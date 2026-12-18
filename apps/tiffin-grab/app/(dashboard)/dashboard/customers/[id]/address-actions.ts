"use server";

import type { AddressInput, SavedAddress } from "@foundry/address";
import { staffAction, type StaffActionOpts } from "@/lib/actions/staff-action.d1";
import { db } from "@/db/d1/client";
import { addressDeps } from "@/lib/wire/deliveries.d1";
import { visible } from "@/lib/wire/viewer.d1";
import { assertCustomerVisible } from "@/lib/tenant/customer-scope.d1";
import { addressScopeFor as addressScopeForD1, createValidatedAddressServiceD1 } from "@/lib/services/addresses.service.d1";
import { assertServiceableD1 } from "@/lib/catalog/serviceable.d1";

const addressService = createValidatedAddressServiceD1(db, addressDeps());
// Staff act only on a customer of their own clients.
const addressScopeFor = async (customerId: string) => {
  await assertCustomerVisible(db, customerId, await visible());
  return addressScopeForD1(db, customerId);
};
const assertAddressServiceable = (input: AddressInput, orgId: string | null | undefined) =>
  assertServiceableD1(db, { postalCode: input.postalCode, address: [input.addressLine, input.city, input.postalCode].filter(Boolean).join(", ") }, orgId ?? null);
import type { ActionResult } from "@/lib/actions/action-result";

// Admin-only, always scoped to the customer whose page this is.
const opts = (customerPublicId: string): StaffActionOpts =>
  ({ guard: { customer: ["manage"] }, revalidate: [[`/dashboard/customers/${customerPublicId}`, "layout"]] });

export async function staffCreateAddress(customerPublicId: string, input: AddressInput): Promise<ActionResult<SavedAddress>> {
  return staffAction(opts(customerPublicId), async () => {
    const s = await addressScopeFor(customerPublicId);
    await assertAddressServiceable(input, s.orgId);
    const { id: _id, ...saved } = await addressService.create(s, input);
    return saved;
  });
}

export async function staffUpdateAddress(customerPublicId: string, publicId: string, input: AddressInput): Promise<ActionResult<SavedAddress>> {
  return staffAction(opts(customerPublicId), async () => {
    const s = await addressScopeFor(customerPublicId);
    await assertAddressServiceable(input, s.orgId);
    return addressService.update(s, publicId, input);
  });
}

export async function staffSetDefaultAddress(customerPublicId: string, publicId: string): Promise<ActionResult> {
  return staffAction(opts(customerPublicId), async () => {
    await addressService.setDefault(await addressScopeFor(customerPublicId), publicId);
  });
}

export async function staffArchiveAddress(customerPublicId: string, publicId: string): Promise<ActionResult<{ movedToDefault: boolean }>> {
  return staffAction(opts(customerPublicId), async () => addressService.archive(await addressScopeFor(customerPublicId), publicId));
}
