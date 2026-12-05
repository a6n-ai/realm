import { createFileRoute } from "@tanstack/react-router";
import { GET } from "@/app/api/captcha/route";

export const Route = createFileRoute("/api/captcha")({ server: { handlers: { GET: () => GET() } } });
