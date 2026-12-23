import { createFileRoute } from "@tanstack/react-router";
import { ActivateView } from "@/components/checkout/activate-view";
import { loadActivate } from "../../../lib/funnel-pages.fns";

export const Route = createFileRoute("/_funnel/activate/$deploymentId")({
  loader: ({ params }) => loadActivate({ data: { id: params.deploymentId } }),
  component: function Activate() {
    const data = Route.useLoaderData();
    return <ActivateView key={data.deploymentId} {...data} />;
  },
});
