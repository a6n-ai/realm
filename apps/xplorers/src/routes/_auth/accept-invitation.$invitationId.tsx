import { createFileRoute } from "@tanstack/react-router";
import { AcceptInvitationForm } from "@/app/(auth)/accept-invitation/[invitationId]/accept-invitation-form";

// No lookup: the invitee has no session yet and getInvitation needs one. The form takes their own email, and the action checks the id.
export const Route = createFileRoute("/_auth/accept-invitation/$invitationId")({
  component: function AcceptInvitation() {
    const { invitationId } = Route.useParams();
    return <AcceptInvitationForm invitationId={invitationId} />;
  },
});
