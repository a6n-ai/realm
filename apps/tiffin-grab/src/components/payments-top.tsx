import { PaymentsFrame } from "@/app/(dashboard)/dashboard/payments/payments-frame";
import { StatCards, type StatCardItem } from "@/components/dashboard/stat-cards";
import { PAYMENT_CARD_ICONS, type PaymentCardIcon } from "./payment-card-icons";

type WireCard = Pick<StatCardItem, "label" | "value" | "hint" | "tone" | "href"> & { icon?: PaymentCardIcon };

export function PaymentsTop({ cards }: { cards: WireCard[] }) {
  return <PaymentsFrame stats={<StatCards items={cards.map((card) => ({ ...card, icon: card.icon && PAYMENT_CARD_ICONS[card.icon] }))} />} />;
}
