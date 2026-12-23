"use client";

import { useRouter } from "@/lib/web/navigation";
import { ChangeEmailForm as SharedChangeEmailForm, type AuthUi } from "@foundry/auth-ui";
import { authClient } from "@/lib/auth/client";

export function ChangeEmailForm({ currentEmail, ui }: { currentEmail?: string | null; ui?: Partial<AuthUi> }) {
  const router = useRouter();
  return (
    <SharedChangeEmailForm
      ui={ui}
      currentEmail={currentEmail}
      onSendCurrentOtp={() =>
        currentEmail
          ? authClient.emailOtp.sendVerificationOtp({ email: currentEmail, type: "email-verification" })
          : Promise.resolve({ error: { message: "No current email on file" } })
      }
      onRequestChange={({ newEmail, otp }) => authClient.emailOtp.requestEmailChange({ newEmail, otp })}
      onConfirmChange={({ newEmail, otp }) => authClient.emailOtp.changeEmail({ newEmail, otp })}
      onSuccess={() => router.refresh()}
    />
  );
}
