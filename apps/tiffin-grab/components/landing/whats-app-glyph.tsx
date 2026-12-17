"use client";

import { trackMeta } from "@foundry/meta-pixel/client";
import { WhatsAppButton } from "@foundry/whatsapp/client";

export { WhatsAppGlyph } from "@foundry/whatsapp/client";
import { hasAnalyticsConsent } from "@/lib/consent";
import { pageSite } from "@/lib/meta/browser";

function beaconContact(eventId: string) {
  const body = JSON.stringify({
    eventName: "Contact",
    eventId,
    eventSourceUrl: window.location.href,
    site: pageSite(),
  });
  const url = "/api/meta/events";
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon(url, blob)) return;
  }
  void fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
}

// The Meta "Contact" event, only with analytics consent.
function trackContact() {
  if (!hasAnalyticsConsent()) return;
  const eventId = crypto.randomUUID();
  trackMeta("Contact", {}, eventId);
  beaconContact(eventId);
}

export function WhatsAppDockLink({ className }: { className?: string }) {
  return <WhatsAppButton href="/wa" onClick={trackContact} className={className} />;
}

