import { createNotificationsHandler } from "@relay/notify";
import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { getDb } from "../../db/client";
import { notifyEngine } from "../../lib/notify/engine";
import { inboxSession } from "../../lib/notify/inbox-session";

// GET the feed, POST mark read, DELETE archive. 401 without a session; a person only ever sees their own rows and the kitchen's announcements.
const handle = async (request: Request) => {
  const who = await inboxSession(env, request.headers);
  return createNotificationsHandler(notifyEngine(getDb(env)), async () => who?.session ?? null)(request);
};

export const Route = createFileRoute("/api/notifications")({
  server: { handlers: { GET: ({ request }) => handle(request), POST: ({ request }) => handle(request), DELETE: ({ request }) => handle(request) } },
});
