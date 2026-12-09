"use client";

import { useRouter } from "@/lib/web/navigation";
import { DeleteAccountForm as SharedDeleteAccountForm, type AuthUi } from "@foundry/auth-ui";
import { deleteMyAccount } from "@/lib/account/actions";

export function DeleteAccountForm({ ui }: { ui?: Partial<AuthUi> }) {
  const router = useRouter();
  return (
    <SharedDeleteAccountForm
      ui={ui}
      onDelete={({ password }) => deleteMyAccount({ password })}
      onSuccess={() => {
        router.push("/");
        router.refresh();
      }}
    />
  );
}
