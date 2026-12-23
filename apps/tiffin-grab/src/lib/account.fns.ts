import { createServerFn } from "@tanstack/react-start";
import { googleSignInEnabled } from "@foundry/auth";
import type { RoleValue } from "@foundry/commons";
import { hasGoogleLinked } from "@/lib/wire/auth-account.d1";
import { isStaffRole } from "@/lib/roles";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { usersService } from "@/lib/wire/users.d1";
import { staffSession } from "./guarded";

// No permission: each page shows only the signed-in staff member's row.

export const loadAccountShell = createServerFn({ method: "GET" }).handler(async () => {
  const { session } = await staffSession();
  return { role: session.user.role as RoleValue };
});

export const loadAccountProfile = createServerFn({ method: "GET" }).handler(async () => {
  const { user } = await staffSession();
  return { image: user.image ?? null, name: user.name ?? null, username: user.displayUsername ?? user.username ?? null };
});

export const loadAccountContact = createServerFn({ method: "GET" }).handler(async () => {
  const { user } = await staffSession();
  const { defaultCountry } = await getAppSettings();
  return { phone: user.phone ?? "", email: user.email ?? "", emailVerified: user.emailVerified ?? false, phoneVerified: user.phoneVerified ?? false, defaultCountry };
});

export const loadAccountSecurity = createServerFn({ method: "GET" }).handler(async () => {
  const { session, user } = await staffSession();
  const google = googleSignInEnabled() ? await hasGoogleLinked(user.publicId) : null;
  return { isStaff: isStaffRole(session.user.role as RoleValue), hasPin: await usersService.hasPin(user.id), email: user.email, google };
});
