import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/notifications/contact-lists/import/loading";
import { ImportView } from "@/app/(dashboard)/dashboard/notifications/contact-lists/import/import-view";
import { loadContactListImport } from "../../../../lib/campaigns.fns";

export const Route = createFileRoute("/dashboard/notifications/contact-lists/import")({
  loader: () => loadContactListImport(),
  pendingComponent: Loading,
  component: ImportView,
});
