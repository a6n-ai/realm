import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { buildUnsubscribeUrl } from "@relay/engine";
import type { TemplateSortColumn } from "@/components/notifications/template-columns";
import type { TemplateStatus } from "@/components/notifications/template-list";
import type { Db } from "@/db/d1/client";
import { appEvent } from "@/db/d1/schema/wallet";
import { campaignConfig } from "@/lib/notifications/campaign-config.d1";
import { availableVariables, type AppEvent } from "@/lib/notifications/event-entities";
import { HIDDEN_EVENTS } from "@/lib/notifications/events";
import { listSystemCampaigns } from "@/lib/notifications/lists.d1";
import { ensureMenuReminder } from "@/lib/notifications/menu-reminder.d1";
import { listTemplates, sampleMap } from "@/lib/notifications/notification-template.service.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

const CHANNEL_ORDER = ["email", "in_app", "sms", "whatsapp"];

async function templateItems(db: Db): Promise<{ items: TemplateStatus[]; configured: number }> {
  const all = await listTemplates(db);

  // event → channel → set of locales (enabled templates only), plus latest update.
  const agg = new Map<string, { channels: Map<string, Set<string>>; updated: number }>();
  for (const t of all) {
    if (!t.enabled) continue;
    const e = agg.get(t.event) ?? { channels: new Map<string, Set<string>>(), updated: 0 };
    const set = e.channels.get(t.channel) ?? new Set<string>();
    set.add(t.locale);
    e.channels.set(t.channel, set);
    e.updated = Math.max(e.updated, t.updatedAt ?? 0);
    agg.set(t.event, e);
  }

  const items: TemplateStatus[] = appEvent.enumValues
    .filter((ev) => !HIDDEN_EVENTS.includes(ev))
    .map((event) => {
      const e = agg.get(event);
      const channels = e
        ? [...e.channels.entries()]
            .map(([channel, locales]) => ({ channel, locales: [...locales].sort() }))
            .sort((a, b) => CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel))
        : [];
      return { event, channels, updatedAt: e?.updated || null };
    });

  const configured = items.filter((i) => i.channels.length > 0).length;
  return { items, configured };
}

export async function templateListPageData(db: Db, search: Record<string, string | undefined>) {
  const sort: SortState<TemplateSortColumn> = parseSort(search, ["event", "channels", "updated"], { column: "event", dir: "asc" });
  const { items, configured } = await templateItems(db);

  const dir = sort.dir === "asc" ? 1 : -1;
  const sorted = items.toSorted((a, b) => {
    const d =
      sort.column === "event"
        ? a.event.localeCompare(b.event)
        : sort.column === "channels"
          ? a.channels.length - b.channels.length
          : (a.updatedAt ?? 0) - (b.updatedAt ?? 0);
    return d * dir;
  });

  return { items: sorted, sort, configured };
}

/** Null without notification:write (the caller's check, passed in): reading this seeds the menu reminder, so it keeps its own check. */
export async function bulkTemplatesPageData(db: Db, canWrite: boolean) {
  if (!canWrite) return null;
  // Seeded on first view so staff can review the copy before the first send.
  await ensureMenuReminder(db);
  const [rows, { timezone }] = await Promise.all([listSystemCampaigns(db), getAppSettingsD1(db)]);
  return { rows: rows.map((r) => ({ ...r, counts: (r.counts ?? {}) as Record<string, number> })), timeZone: timezone };
}

export const isTemplateEvent = (event: string) => appEvent.enumValues.includes(event as AppEvent) && !HIDDEN_EVENTS.includes(event);

export async function templatePageData(db: Db, event: string) {
  if (!isTemplateEvent(event)) return null;

  const all = await listTemplates(db);
  const initial = all
    .filter((t) => t.event === event)
    .map((t) => ({
      channel: t.channel as "email" | "in_app",
      locale: t.locale as "en" | "fr",
      subject: t.subject,
      body: t.body ?? "",
      html: t.html ?? "",
      text: t.text ?? "",
      enabled: t.enabled,
      revision: t.revision,
    }));

  const config = await campaignConfig(db);
  const footer = config
    ? {
        url: buildUnsubscribeUrl(config.unsubscribe.baseUrl, config.unsubscribe.secret, "preview@example.com"),
        sender: config.sender.name,
        address: config.sender.postalAddress,
      }
    : undefined;

  return { event, variables: availableVariables(event as AppEvent), samples: sampleMap(event as AppEvent), initial, footer };
}
