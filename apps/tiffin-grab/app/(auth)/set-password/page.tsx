import { setPasswordGate } from "@/lib/auth/auth-gates";
import { SetPasswordForm } from "./set-password-form";

export const dynamic = "force-dynamic";

export default async function SetPasswordPage() {
  await setPasswordGate();
  return <SetPasswordForm />;
}
