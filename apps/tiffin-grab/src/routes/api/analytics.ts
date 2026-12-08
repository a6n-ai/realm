import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/analytics/route";
import { otherMethods } from "../../lib/other-methods";

export const Route = createFileRoute("/api/analytics")({ server: { handlers: { ANY: otherMethods("GET"), GET: ({ request }) => GET(request) } } });
