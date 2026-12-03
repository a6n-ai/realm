import { createFileRoute } from "@tanstack/react-router";
import { goToOrder } from "../../../lib/delivery.fns";

export const Route = createFileRoute("/dashboard/go/$id")({
  loader: ({ params }) => goToOrder({ data: params.id }),
});
