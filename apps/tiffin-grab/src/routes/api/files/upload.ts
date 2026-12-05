import { createFileRoute } from "@tanstack/react-router";
import { POST } from "@/app/api/files/upload/route";
import { otherMethods } from "../../../lib/other-methods";

export const Route = createFileRoute("/api/files/upload")({ server: { handlers: { ANY: otherMethods("POST"), POST: ({ request }) => POST(request) } } });
