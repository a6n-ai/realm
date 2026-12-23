import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/realtime/token/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/realtime/token")({ server: { handlers: { ANY: otherMethods("GET"), GET: ({ request }) => GET(request) } } });
