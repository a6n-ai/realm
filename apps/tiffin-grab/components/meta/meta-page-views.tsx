"use client";

import { useEffect } from "react";
import { usePathname } from "@/lib/web/navigation";
import { trackMeta } from "@foundry/meta-pixel/client";
import { pageSite, subscribeMetaPixel } from "@/lib/meta/browser";
import { sendMetaClientEvent } from "@/lib/meta/actions";

type MetaPvWindow = Window & { __tgMetaPv?: string };

/** The analytics bootstrap covers the first view; this covers client navigations, with a shared Pixel + CAPI event_id. */
export function MetaPageViews() {
  const pathname = usePathname();

  useEffect(() => {
    return subscribeMetaPixel(() => {
      if (pathname.startsWith("/dashboard")) return;
      const w = window as MetaPvWindow;
      if (w.__tgMetaPv === pathname) return;
      w.__tgMetaPv = pathname;

      const eventId = crypto.randomUUID();
      trackMeta("PageView", {}, eventId);
      void sendMetaClientEvent({
        eventName: "PageView",
        eventId,
        eventSourceUrl: window.location.href,
        site: pageSite(),
      });
    });
  }, [pathname]);

  return null;
}
