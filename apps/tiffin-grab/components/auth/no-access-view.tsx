import { AuthPanel, AuthScreen } from "@foundry/auth-ui";
import { SignOutButton } from "@/app/(auth)/no-access/sign-out-button";
import { AuthLogo } from "@/components/auth/auth-kit";

export function NoAccessView({ email }: { email: string }) {
  return (
    <AuthScreen>
      <AuthPanel
        art={<AuthLogo />}
        title="No console access yet"
        tagline="Your account is signed in, but it hasn't been given access to the TiffinGrab console. Ask an administrator to grant it."
      >
        <div className="flex flex-1 flex-col gap-5">
          <p className="text-subhead">
            <span className="text-muted-foreground">Signed in as </span>
            <span className="font-medium [overflow-wrap:anywhere]">{email}</span>
          </p>
          <div className="pt-1">
            <SignOutButton />
          </div>
        </div>
      </AuthPanel>
    </AuthScreen>
  );
}
