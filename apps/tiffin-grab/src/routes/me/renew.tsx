import { createFileRoute } from "@tanstack/react-router";
import { OrbLoading } from "@/components/customer/orb-loading";
import { RenewPageView } from "@/components/renew/renew-page-view";
import { loadRenew } from "../../lib/customer-pages.fns";

export const Route = createFileRoute("/me/renew")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => search,
  preload: false,
  loader: ({ deps }) => loadRenew({ data: deps }),
  head: ({ loaderData }) => (loaderData?.kind === "health" ? { meta: [{ title: loaderData.text.title }, { name: "description", content: loaderData.text.description }] } : {}),
  pendingComponent: OrbLoading,
  component: function Renew() {
    return <RenewPageView data={Route.useLoaderData()} />;
  },
});
