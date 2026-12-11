import { AdminNotice } from "@/components/ds/admin-notice";

export function RelayCampaignGone() {
  return (
    <AdminNotice tone="warning" title="Campaign not found">
      That campaign no longer exists. Go back to the list and pick another.
    </AdminNotice>
  );
}
