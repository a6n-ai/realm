import type { AddressInput } from "@foundry/address";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { parseCanadianPostalCode } from "@/lib/catalog/postal";
import {
  AddressRetargetError,
  createAddressServiceD1,
  retargetAddress,
  type AddressDeps,
  type AddressScope,
} from "./addresses.d1";

export { AddressRetargetError, createAddressServiceD1, retargetAddress, type AddressDeps, type AddressScope };

/**
 * D1 twin of `addressService`: enforces Canadian postal codes on every create/update before delegating
 * to `createAddressServiceD1`. Zone coverage remains the caller's check (waitlisted orders save out-of-zone addresses).
 */
export function createValidatedAddressServiceD1(db: Db, deps: AddressDeps) {
  const base = createAddressServiceD1(db, deps);
  return {
    ...base,
    create: (
      scope: AddressScope,
      input: AddressInput,
      opts?: { makeDefault?: boolean; coords?: { lat: number; lng: number } | null; ifExists?: "reuse" },
    ) => base.create(scope, { ...input, postalCode: parseCanadianPostalCode(input.postalCode) }, opts),
    update: (scope: AddressScope, id: string, input: AddressInput) =>
      base.update(scope, id, { ...input, postalCode: parseCanadianPostalCode(input.postalCode) }),
  };
}

/** Resolves a customer's user id into the scope `createValidatedAddressServiceD1` takes. */
export async function addressScopeFor(db: Db, userId: string, orgId: string | null = null): Promise<AddressScope> {
  const [u] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.id, userId)).limit(1);
  if (!u) throw new Error("User not found");
  return { userId: u.id, orgId };
}
