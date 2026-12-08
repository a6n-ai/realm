import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/account/profile/loading";
import { ProfileSection } from "@/components/account/sections/profile-section";
import { loadAccountProfile } from "../../../lib/account.fns";

export const Route = createFileRoute("/dashboard/account/profile")({
  loader: () => loadAccountProfile(),
  pendingComponent: Loading,
  component: function AccountProfile() {
    return <ProfileSection {...Route.useLoaderData()} />;
  },
});
