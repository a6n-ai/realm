import { invitationError } from "@/lib/auth/invitation-error";
import { AcceptInvitationForm } from "./accept-invitation-form";

export const dynamic = "force-dynamic";

export default async function AcceptInvitationPage({
  params,
  searchParams,
}: {
  params: Promise<{ invitationId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { invitationId } = await params;
  return <AcceptInvitationForm invitationId={invitationId} initialError={invitationError((await searchParams).error)} />;
}
