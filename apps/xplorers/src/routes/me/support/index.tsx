import { createFileRoute } from "@tanstack/react-router";
import { LifeBuoyIcon } from "lucide-react";
import { SupportView } from "@/app/(customer)/me/support/support-view";
import { PageSkeleton } from "@/components/customer/page-skeleton";
import { loadMeSupport } from "../../../lib/customer.fns";

export const Route = createFileRoute("/me/support/")({
  validateSearch: (s: Record<string, unknown>) => ({ bookingId: typeof s.bookingId === "string" ? s.bookingId : undefined }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadMeSupport({ data: deps }),
  pendingComponent: () => <PageSkeleton icon={LifeBuoyIcon} title="Support" subtitle="Start a chat on a topic, or pick up where you left off." layout="list" />,
  component: function MeSupport() {
    return <SupportView {...Route.useLoaderData()} />;
  },
});
