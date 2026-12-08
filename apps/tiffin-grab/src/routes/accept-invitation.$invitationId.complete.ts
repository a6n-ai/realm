import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/(auth)/accept-invitation/[invitationId]/complete/route";

// The magic link of a staff invitation lands here and the Next handler accepts it; outside the auth layout, it renders nothing.
export const Route = createFileRoute("/accept-invitation/$invitationId/complete")({
  server: { handlers: { GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }) } },
});
