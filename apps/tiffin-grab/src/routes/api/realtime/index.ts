import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/realtime/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/realtime/")({ server: { handlers: { ANY: otherMethods("GET"), GET: ({ request }) => GET(request) } } });
