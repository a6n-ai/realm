import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/realtime/typing/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/realtime/typing")({ server: { handlers: { ANY: otherMethods("POST"), POST: ({ request }) => POST(request) } } });
