"use server";

import { db } from "@/db/d1/client";
import { requireCustomer } from "@/lib/account/customer.d1";
import { revalidateAccount } from "@/lib/account/revalidate";
import { runAction, type ActionResult } from "@/lib/actions/action-result";
import { unlink } from "./linking.d1";

export async function disconnectMyWhatsApp(): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireCustomer();
    await unlink(db, { userId: user.id });
    revalidateAccount();
  });
}
