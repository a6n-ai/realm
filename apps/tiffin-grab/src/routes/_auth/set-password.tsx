import { createFileRoute } from "@tanstack/react-router";
import { SetPasswordForm } from "@/app/(auth)/set-password/set-password-form";
import { checkSetPassword } from "../../lib/auth-pages.fns";

export const Route = createFileRoute("/_auth/set-password")({
  loader: () => checkSetPassword(),
  component: SetPasswordForm,
});
