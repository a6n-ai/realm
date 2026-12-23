import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/captcha/route";
import { otherMethods } from "../../lib/other-methods";

export const Route = createFileRoute("/api/captcha")({ server: { handlers: { ANY: otherMethods("GET"), GET: () => GET() } } });
