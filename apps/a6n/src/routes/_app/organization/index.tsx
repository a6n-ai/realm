import { DeniedState, ErrorState } from "@foundry/console/error-state";
import { type DetailField, DetailsScreen } from "@foundry/console/org/details";
import { FieldSkeleton, Loading, SettingsCardSkeleton } from "@foundry/console/org/skeletons";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { errorText } from "../../../lib/error-copy";
import { readDetailsFn, saveDetailsFn } from "../../../lib/organization/organization.fns";

export const Route = createFileRoute("/_app/organization/")({
  loader: () => readDetailsFn(),
  pendingComponent: () => <DetailsSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: DetailsPage,
});

const TITLE = "Organisation name";
const DESCRIPTION = "The name people see in the sidebar and in invites.";

const FIELDS: DetailField[] = [
  { key: "name", label: "Organisation name", maxLength: 80, required: true },
  { key: "phone", label: "Phone", type: "tel", maxLength: 30 },
  { key: "email", label: "Email", type: "email", maxLength: 120 },
  { key: "address", label: "Address", maxLength: 200 },
  { key: "city", label: "City", maxLength: 80 },
];

function DetailsSkeleton() {
  return (
    <div className="px-4 pb-8">
      <SettingsCardSkeleton title={TITLE} description={DESCRIPTION}>
        <div className="grid max-w-sm gap-4">
          {FIELDS.map((f) => (
            <FieldSkeleton key={f.key} />
          ))}
        </div>
      </SettingsCardSkeleton>
      <Loading />
    </div>
  );
}

function DetailsPage() {
  const details = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  if (!details) return <DeniedState />;
  return (
    <DetailsScreen
      fields={FIELDS}
      values={details}
      description={DESCRIPTION}
      hint="Up to 80 characters."
      title={TITLE}
      saveLabel="Save name"
      savedMessage="Organisation renamed"
      savedDescription={(v) => v.name!.trim()}
      readOnlyHint="Only owners and admins can rename the organisation."
      canEdit={shell.permissions.includes("organization:update")}
      onSave={(v) => saveDetailsFn({ data: { name: v.name!, phone: v.phone!, email: v.email!, address: v.address!, city: v.city! } })}
      errorText={errorText}
      onChanged={() => router.invalidate()}
    />
  );
}
