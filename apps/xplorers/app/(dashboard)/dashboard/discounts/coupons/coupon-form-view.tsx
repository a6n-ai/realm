import { SectionCard } from "@foundry/design-system";
import { CouponForm, type CouponFormValues } from "./coupon-form";

type Props = { title: string; publicId?: string; initial: CouponFormValues; methods: { id: string; label: string }[]; timeZone: string };

export function CouponFormView({ title, publicId, initial, methods, timeZone }: Props) {
  return (
    <SectionCard title={title}>
      <CouponForm publicId={publicId} initial={initial} methods={methods} timeZone={timeZone} />
    </SectionCard>
  );
}
