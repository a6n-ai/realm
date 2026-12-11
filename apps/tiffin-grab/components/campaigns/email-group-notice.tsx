import { AdminNotice } from "@/components/ds/admin-notice";

export function EmailGroupNotice() {
  return (
    <AdminNotice tone="warning" title="Email this group">
      Email this group: choose New campaign, then pick this customer group as the audience.
    </AdminNotice>
  );
}
