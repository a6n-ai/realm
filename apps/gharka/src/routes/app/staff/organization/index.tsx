import { DetailsScreen } from "@foundry/console/org/details";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { errorText } from "../../../../lib/error-copy";
import { renameOwnOrganizationFn } from "../../../../lib/organization/organization.fns";

export const Route = createFileRoute("/app/staff/organization/")({ component: DetailsPage });

function DetailsPage() {
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  return (
    <DetailsScreen
      fields={[{ key: "name", label: "Organisation name", maxLength: 80, required: true }]}
      values={{ name: shell.organization?.name ?? "" }}
      canEdit={shell.permissions.includes("organization:update")}
      onSave={(v) => renameOwnOrganizationFn({ data: { name: v.name! } })}
      errorText={errorText}
      onChanged={() => router.invalidate()}
    />
  );
}
