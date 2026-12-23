import { createFileRoute } from "@tanstack/react-router";
import { AcceptInvitationForm } from "@/app/(auth)/accept-invitation/[invitationId]/accept-invitation-form";
import { invitationError } from "@/lib/auth/invitation-error";

export const Route = createFileRoute("/_auth/accept-invitation/$invitationId/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  component: function AcceptInvitation() {
    const { invitationId } = Route.useParams();
    return <AcceptInvitationForm key={invitationId} invitationId={invitationId} initialError={invitationError(Route.useSearch().error)} />;
  },
});
