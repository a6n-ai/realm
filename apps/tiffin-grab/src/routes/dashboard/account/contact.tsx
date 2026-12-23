import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/account/contact/loading";
import { ContactSection } from "@/components/account/sections/contact-section";
import { loadAccountContact } from "../../../lib/account.fns";

export const Route = createFileRoute("/dashboard/account/contact")({
  loader: () => loadAccountContact(),
  pendingComponent: Loading,
  component: function AccountContact() {
    return <ContactSection {...Route.useLoaderData()} />;
  },
});
