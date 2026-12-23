import { createFileRoute, redirect } from "@tanstack/react-router";
import { SetPasswordForm } from "@/app/(auth)/set-password/set-password-form";
import { checkSetPassword } from "../../lib/auth-pages.fns";

export const Route = createFileRoute("/_auth/set-password")({
  loader: async () => {
    const { redirectTo } = await checkSetPassword();
    if (redirectTo) throw redirect({ href: redirectTo });
  },
  component: SetPasswordForm,
});
