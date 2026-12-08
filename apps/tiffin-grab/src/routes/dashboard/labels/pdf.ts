import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/(dashboard)/dashboard/labels/pdf/route";

// The Next handler as it is: it checks delivery:read itself.
export const Route = createFileRoute("/dashboard/labels/pdf")({
  server: { handlers: { GET: ({ request }) => GET(request) } },
});
