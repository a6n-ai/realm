"use server";

import { headers } from "@/lib/web/headers";
import { getAuthD1 } from "@/lib/auth/index.d1";
import { getSession } from "@/lib/auth/session.d1";
import { clearLock } from "@/lib/auth/lock";
import { usersService } from "@/lib/wire/users.d1";

export async function verifyPinAction(pin: string): Promise<{ ok: boolean; forcePassword?: boolean }> {
  const session = await getSession();
  if (!session?.user?.id) return { ok: false, forcePassword: true };
  const res = await usersService.verifyPin(session.user.id, pin);
  if (res.ok) {
    await clearLock();
    return { ok: true };
  }
  if (res.forcePassword) {
    await clearLock();
    await getAuthD1().api.signOut({ headers: await headers() });
    return { ok: false, forcePassword: true };
  }
  return { ok: false };
}
