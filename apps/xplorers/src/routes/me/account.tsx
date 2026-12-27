import { createFileRoute } from "@tanstack/react-router";
import { SettingsIcon } from "lucide-react";
import { AccountPage } from "@/components/customer/account/account-page";
import { sectionFromSlug } from "@/components/customer/account/sections.config";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeAccount } from "../../lib/customer.fns";

export const Route = createFileRoute("/me/account")({
  validateSearch: (s: Record<string, unknown>) => ({ section: typeof s.section === "string" ? s.section : undefined }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMeAccount({ data: deps }),
  pendingComponent: () => <PageSkeleton icon={SettingsIcon} title="Settings" layout="form" />,
  component: function MeAccount() {
    const { section, ...rest } = Route.useLoaderData();
    return <AccountPage {...rest} active={sectionFromSlug(section)} />;
  },
});
