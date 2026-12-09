"use client";

import { useRouter } from "@/lib/web/navigation";
import { GoogleConnection } from "@foundry/auth-ui";
import type { AuthUi } from "@foundry/auth-ui";
import { authClient } from "@/lib/auth/client";

export function GoogleConnectionField({
  connected,
  callbackURL,
  ui,
}: {
  connected: boolean;
  callbackURL: string;
  ui?: Partial<AuthUi>;
}) {
  const router = useRouter();
  return (
    <GoogleConnection
      connected={connected}
      ui={ui}
      // By default Better Auth only links a Google account with this account's email.
      onConnect={() => authClient.linkSocial({ provider: "google", callbackURL })}
      onDisconnect={async () => {
        // Better Auth 1.7 unlinks by account row id, not provider.
        const list = await authClient.listAccounts();
        if (list.error) return list;
        const google = list.data.find((a) => a.providerId === "google");
        if (!google) return { error: { message: "No Google account is linked." } };
        const res = await authClient.unlinkAccount({ accountId: google.id });
        if (!res.error) router.refresh();
        return res;
      }}
    />
  );
}
