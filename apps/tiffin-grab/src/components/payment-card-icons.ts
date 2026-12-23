import {
  ActivityIcon,
  AlertCircleIcon,
  AlertTriangleIcon,
  BanknoteIcon,
  CircleCheckIcon,
  CircleXIcon,
  ClockIcon,
  CreditCardIcon,
  HourglassIcon,
  ReceiptIcon,
  SigmaIcon,
  TicketPercentIcon,
  TimerOffIcon,
  Undo2Icon,
  WebhookIcon,
  WrenchIcon,
} from "lucide-react";

// An icon is a component, which cannot cross a server function: the loader sends its name.
export const PAYMENT_CARD_ICONS = {
  activity: ActivityIcon,
  alert: AlertCircleIcon,
  warning: AlertTriangleIcon,
  banknote: BanknoteIcon,
  check: CircleCheckIcon,
  cross: CircleXIcon,
  clock: ClockIcon,
  card: CreditCardIcon,
  hourglass: HourglassIcon,
  receipt: ReceiptIcon,
  sigma: SigmaIcon,
  discount: TicketPercentIcon,
  expired: TimerOffIcon,
  refund: Undo2Icon,
  webhook: WebhookIcon,
  wrench: WrenchIcon,
};

export type PaymentCardIcon = keyof typeof PAYMENT_CARD_ICONS;
