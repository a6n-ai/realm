import { PageShell, SectionCard } from "@foundry/design-system";
import { DiscountsHeader } from "../../discounts/discounts-header";
import { DiscountForm, type DiscountFormValues } from "./discount-form";

type Props = {
  title: string;
  subtitle?: string;
  publicId?: string;
  initial: DiscountFormValues;
  classes: React.ComponentProps<typeof DiscountForm>["classes"];
  timeZone: string;
};

export function DiscountFormView({ title, subtitle, publicId, initial, classes, timeZone }: Props) {
  return (
    <PageShell>
      <DiscountsHeader />
      <SectionCard title={title} subtitle={subtitle}>
        <DiscountForm publicId={publicId} initial={initial} classes={classes} timeZone={timeZone} />
      </SectionCard>
    </PageShell>
  );
}
