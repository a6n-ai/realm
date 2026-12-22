import type { ComponentProps } from "react";
import type { Checkout } from "@/components/checkout/checkout";


export type CheckoutProps = Omit<ComponentProps<typeof Checkout>, "plan" | "closeHref" | "handoff">;
