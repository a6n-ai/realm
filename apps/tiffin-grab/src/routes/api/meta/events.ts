import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/meta/events/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/meta/events")({ server: { handlers: { ANY: otherMethods("POST"), POST: ({ request }) => POST(request) } } });
