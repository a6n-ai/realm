import { AdminNotice } from "@/components/ds/admin-notice";

export function RelayNotSetUpNotice() {
  return (
    <AdminNotice tone="warning" title="Campaigns are moving to Relay">
      Campaigns for this brand now go through Relay, but Relay is not set up yet. Ask an admin to finish the setup.
    </AdminNotice>
  );
}

export function EmailGroupNotice() {
  return (
    <AdminNotice tone="warning" title="Email this group">
      Email this group: choose New campaign, then pick this customer group as the audience.
    </AdminNotice>
  );
}
