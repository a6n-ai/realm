import { renderEmailTemplate } from "@relay/email";
import { adminRoute } from "@/lib/notifications/admin-route";
import { sampleVars } from "@/lib/notifications/notification-template.service.d1";

export const POST = adminRoute(async (req) => {
  const { event, subject, body } = await req.json();
  const { html } = await renderEmailTemplate({ subject, body, vars: sampleVars(event), appName: "TiffinGrab" });
  return new Response(html, { headers: { "content-type": "text/html" } });
});
