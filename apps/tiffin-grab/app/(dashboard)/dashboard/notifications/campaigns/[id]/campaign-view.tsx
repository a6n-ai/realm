import type { ReactNode } from "react";
import { BackButton, SectionCard } from "@foundry/design-system";
import { Badge } from "@foundry/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@foundry/ui/tabs";
import { CampaignAnalytics } from "@relay/engine/ui/campaign-analytics";
import { CampaignCompleteButton } from "@relay/engine/ui/campaign-complete-button";
import { CampaignContentSection } from "@relay/engine/ui/campaign-content-section";
import { CampaignDeleteButton } from "@relay/engine/ui/campaign-delete-button";
import { CampaignDuplicateButton } from "@relay/engine/ui/campaign-duplicate-button";
import { CampaignFlow } from "@relay/engine/ui/campaign-flow/campaign-flow";
import { parseStep } from "@relay/engine/ui/campaign-flow/steps";
import { CampaignRetriggerButton } from "@relay/engine/ui/campaign-retrigger-button";
import { CampaignRetryFailedButton } from "@relay/engine/ui/campaign-retry-failed-button";
import { formatConsentDate } from "@relay/engine/ui/date";
import { RelayNotSetUpNotice } from "@/components/campaigns/relay-not-set-up-notice";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { BRANDS, SITES } from "@/lib/brand";
import type { CampaignDetail } from "@/lib/notifications/campaigns.page-data.d1";
import { ResubscribeLinkButton } from "../../resubscribe-link-button";
import { RefreshResultsButton } from "./refresh-results-button";

// "Default sender" is TiffinGrab's campaign address, so only the other brands are listed.
const SENDERS = SITES.filter((b) => b !== "tiffingrab").map((b) => ({ value: b, label: BRANDS[b].name }));

// Oldest notification_outbox row in prod: earlier per-recipient send rows were lost.
const OUTBOX_KEPT_SINCE = Date.UTC(2026, 8, 28, 11);

/** `closed`: the brand's campaigns go through Relay but Relay is not set up, so nothing here may create, send or copy a campaign. */
export function CampaignView({ detail: row, step, bulkRuns, logs, closed = false }: { detail: CampaignDetail; step: string | undefined; bulkRuns: ReactNode; logs: ReactNode; closed?: boolean }) {
  const { isSystem, sendable, failedCount, staleGroupNames, content, previewContent, lists, timeZone, from, footer, unsubscribes, counts } = row;
  const retriggerable =
    !isSystem &&
    !closed &&
    (row.status === "sent" || row.status === "completed" || row.status === "paused" || row.status === "cancelled");
  const staleAlert = staleGroupNames.length ? (
    <Alert variant="warning">
      <AlertTitle>Customer group lists are out of date</AlertTitle>
      <AlertDescription>
        {staleGroupNames.join(", ")} could not be refreshed. Sending or scheduling a campaign that uses these groups is blocked until it succeeds.
      </AlertDescription>
    </Alert>
  ) : null;

  if (sendable && !closed) {
    const channel = row.channels[0] ?? "email";
    // data-campaign-editor hides the section chrome and floating buttons (app.css).
    return (
      <div data-campaign-editor className="space-y-4">
        {staleAlert}
        <CampaignFlow
          actions={
            <>
              <CampaignDuplicateButton campaignPublicId={row.publicId} campaignName={row.name} lists={lists} timeZone={timeZone} />
              <CampaignDeleteButton campaignPublicId={row.publicId} name={row.name} />
            </>
          }
          campaignPublicId={row.publicId}
          senders={SENDERS}
          brand={row.brand === "tiffingrab" ? null : row.brand}
          name={row.name}
          status={row.status as "draft" | "scheduled"}
          step={parseStep(step)}
          channel={channel}
          content={content.find((c) => c.channel === channel) ?? null}
          audience={row.audience}
          lists={lists}
          timeZone={timeZone}
          footer={footer}
          from={from}
          unsubscribedHref="/dashboard/notifications/unsubscribed"
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {closed ? <RelayNotSetUpNotice /> : null}
      <BackButton
        href={isSystem ? "/dashboard/notifications/templates" : "/dashboard/notifications/campaigns"}
        label={isSystem ? "Templates" : "All campaigns"}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-balance">{row.name}</h1>
          <p className="text-sm text-muted-foreground">
            <Badge variant="outline">{isSystem ? "bulk" : row.status}</Badge>{" "}
            <span className="ml-2">{row.channels.join(", ")}</span>
          </p>
        </div>
        <div className="flex gap-2">
          {!isSystem && !closed && (
            <CampaignDuplicateButton campaignPublicId={row.publicId} campaignName={row.name} lists={lists} timeZone={timeZone} />
          )}
          {!isSystem && row.sentAt != null && <RefreshResultsButton campaignPublicId={row.publicId} />}
          {!isSystem && row.status === "sent" && <CampaignCompleteButton campaignPublicId={row.publicId} />}
          {retriggerable && <CampaignRetriggerButton campaignPublicId={row.publicId} lists={lists} />}
          {failedCount > 0 && (
            <CampaignRetryFailedButton campaignPublicId={row.publicId} failedCount={failedCount} />
          )}
        </div>
      </div>

        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            {isSystem && <TabsTrigger value="runs">Bulk runs</TabsTrigger>}
            <TabsTrigger value="logs">Logs</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="space-y-6 pt-4">
            <SectionCard
              title="Results"
              subtitle={isSystem ? "All runs combined, from SES feedback." : "Counts recorded at send time and from SES feedback."}
            >
              <CampaignAnalytics counts={counts} />
            </SectionCard>
            <SectionCard title="Content" subtitle="One row per channel and locale.">
              <CampaignContentSection autosaveDraft={row.status === "draft" && !isSystem} campaignPublicId={row.publicId} content={previewContent} editable={isSystem} footer={footer} from={from} />
            </SectionCard>
            <SectionCard
              title="Unsubscribed"
              subtitle={
                unsubscribes.length > 0
                  ? "Opted out of marketing from this campaign's send."
                  : "No one has unsubscribed from this campaign."
              }
            >
              {unsubscribes.length > 0 && (
                <div className="divide-y">
                  {unsubscribes.map((u) => (
                    <div key={u.address} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="font-mono">{u.address}</span>
                      <span className="flex items-center gap-2 text-muted-foreground">
                        {formatConsentDate(u.createdAt, timeZone)}
                        <ResubscribeLinkButton address={u.address} />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </TabsContent>
          {isSystem && (
            <TabsContent value="runs" className="pt-4">
              <SectionCard title="Bulk runs" subtitle="Each send of this template, newest first. Opens come from SES and lag a little.">
                {bulkRuns}
              </SectionCard>
            </TabsContent>
          )}
          <TabsContent value="logs" className="pt-4">
            <SectionCard
              title="Logs"
              subtitle={
                // Per-recipient rows from before 2026-09-28 were not kept; the counts on the campaign row were.
                row.sentAt != null && row.sentAt < OUTBOX_KEPT_SINCE
                  ? "Per-recipient logs start 28 Sep 2026; this campaign was sent before that. Results still has its totals."
                  : "Sends for this campaign."
              }
            >
              {logs}
            </SectionCard>
          </TabsContent>
        </Tabs>
    </div>
  );
}
