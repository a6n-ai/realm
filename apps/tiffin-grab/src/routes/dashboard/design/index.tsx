import { createFileRoute } from "@tanstack/react-router";
import { DesignView } from "@/app/(dashboard)/dashboard/design/design-view";
import Loading from "@/app/(dashboard)/dashboard/design/(index)/loading";
import { loadDesignDemo } from "../../../lib/delivery.fns";

export const Route = createFileRoute("/dashboard/design/")({
  loader: () => loadDesignDemo(),
  pendingComponent: Loading,
  component: DesignView,
});
