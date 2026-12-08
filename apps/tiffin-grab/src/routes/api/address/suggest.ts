import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/address/suggest/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/address/suggest")({ server: { handlers: { ANY: otherMethods("POST"), POST: ({ request }) => POST(request) } } });
