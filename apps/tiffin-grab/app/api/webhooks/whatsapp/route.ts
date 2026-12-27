import { verifyLeadgenChallenge } from "@foundry/meta-pixel";
import { db } from "@/db/d1/client";
import { serviceState } from "@/lib/whatsapp-service/config.d1";
import { handleWhatsAppWebhook } from "@/lib/whatsapp-service/process.d1";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * WhatsApp webhook of the shared TiffinGrab number.
 * GET: hub challenge verification. POST: customer messages, team replies and disconnect notices.
 * Subscribe to messages, smb_message_echoes and account_update.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const state = await serviceState(db);
  if (state.state === "unset") return new Response("WhatsApp self-service is not configured", { status: 503 });
  const challenge = verifyLeadgenChallenge({
    mode: url.searchParams.get("hub.mode"),
    verifyToken: url.searchParams.get("hub.verify_token"),
    challenge: url.searchParams.get("hub.challenge"),
    expectedVerifyToken: state.verifyToken,
  });
  if (!challenge) return new Response("Forbidden", { status: 403 });
  return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
}

export async function POST(req: Request) {
  const { status } = await handleWhatsAppWebhook(await req.text(), req.headers.get("x-hub-signature-256"));
  return new Response(null, { status });
}
