import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/account/security/loading";
import { DeleteAccountSection } from "@/components/account/sections/delete-account-section";
import { EmailSection } from "@/components/account/sections/email-section";
import { GoogleSection } from "@/components/account/sections/google-section";
import { PasswordSection } from "@/components/account/sections/password-section";
import { PinSection } from "@/components/account/sections/pin-section";
import { loadAccountSecurity } from "../../../lib/account.fns";

export const Route = createFileRoute("/dashboard/account/security")({
  loader: () => loadAccountSecurity(),
  pendingComponent: Loading,
  component: function AccountSecurity() {
    const { isStaff, hasPin, email, google } = Route.useLoaderData();
    return (
      <div className="space-y-5">
        {isStaff && <PinSection hasPin={hasPin} />}
        <EmailSection currentEmail={email} />
        {google !== null && <GoogleSection connected={google} />}
        <PasswordSection />
        <DeleteAccountSection />
      </div>
    );
  },
});
