import { createFileRoute, Outlet } from "@tanstack/react-router";
import CustomerGroupsError from "@/app/(dashboard)/dashboard/customer-groups/error";
import { segmentFailed } from "../../../components/segment-failed";

export const Route = createFileRoute("/dashboard/customer-groups")({
  errorComponent: segmentFailed(CustomerGroupsError),
  component: Outlet,
});
