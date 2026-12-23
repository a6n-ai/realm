"use client";

import { ChangePasswordForm as SharedChangePasswordForm, type AuthUi } from "@foundry/auth-ui";
import { authClient, useSession } from "@/lib/auth/client";

export function ChangePasswordForm({ ui }: { ui?: Partial<AuthUi> }) {
  const { data: session } = useSession();
  const email = session?.user?.email;

  return (
    <SharedChangePasswordForm
      ui={ui}
      onChangePassword={({ currentPassword, newPassword }) =>
        authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })
      }
      // The code goes to the session's email, never a typed one, so there is nothing to enumerate.
      forgotCurrent={
        email
          ? {
              email,
              onSendEmailOtp: (to) => authClient.emailOtp.requestPasswordReset({ email: to }),
              onResetWithEmailOtp: ({ email: to, otp, password }) =>
                authClient.emailOtp.resetPassword({ email: to, otp, password }),
            }
          : undefined
      }
    />
  );
}
