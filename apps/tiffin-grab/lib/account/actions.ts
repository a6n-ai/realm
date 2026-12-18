"use server";

import { runAction, type ActionResult } from "@/lib/actions/action-result";
import { requireCustomer } from "@/lib/account/customer.d1";
import { revalidateAccount } from "@/lib/account/revalidate";
import { usersService } from "@/lib/wire/users.d1";

// Phone only: email changes through the OTP change-email flow, or any signed-in session could swap the login identity
// with no code.
export async function updateMyContact(input: { phone: string }): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireCustomer();
    await usersService.updateContact(user.id, { phone: input.phone });
    revalidateAccount();
  });
}

export async function updateMyPreferences(input: {
  dietaryNotes?: string;
  allergens?: string[];
  deliveryNotes?: string;
  notifyEmail?: boolean;
  notifySms?: boolean;
}): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireCustomer();
    await usersService.updatePreferences(user.id, input);
    revalidateAccount();
  });
}

export async function updateMyProfile(input: { name?: string; username?: string }): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireCustomer();
    await usersService.updateProfile(user.id, input);
    revalidateAccount();
  });
}

// PinForm reads { ok, message }: a refusal reaches it as a message, never a throw.
const pinResult = (r: ActionResult): { ok: boolean; message?: string } => ("error" in r ? { ok: false, message: r.error } : { ok: true });

export async function setMyPin(currentPassword: string, newPin: string): Promise<{ ok: boolean; message?: string }> {
  return pinResult(
    await runAction(async () => {
      const user = await requireCustomer();
      await usersService.setPin(user.id, currentPassword, newPin);
      revalidateAccount();
    }),
  );
}

export async function removeMyPin(currentPassword: string): Promise<{ ok: boolean; message?: string }> {
  return pinResult(
    await runAction(async () => {
      const user = await requireCustomer();
      await usersService.removePin(user.id, currentPassword);
      revalidateAccount();
    }),
  );
}

/** Soft delete (contact anonymized, sessions revoked), never hard delete: business history is preserved. */
export async function deleteMyAccount(input: { password: string }): Promise<{ error?: string }> {
  await requireCustomer();
  return usersService.deleteMyAccount(input);
}
