import type { ComponentProps, ReactNode } from "react";
import { Badge } from "@/components/reui/badge";

export function ReasonBadge({ variant, children }: { variant: ComponentProps<typeof Badge>["variant"]; children: ReactNode }) {
  return <Badge variant={variant}>{children}</Badge>;
}
