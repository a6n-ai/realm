import { StripeSettingsSkeleton } from "./stripe-settings-skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" className="grid gap-4">
      <StripeSettingsSkeleton />
    </div>
  );
}
