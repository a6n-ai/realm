import { ValidationError } from "@foundry/commons";

/** Stable identity of an error a UI branches on; the message is for display only. */
export type CouponErrorCode = "invalid_code" | "payment_method";

export class CouponError extends ValidationError {
  constructor(message: string, readonly errorCode?: CouponErrorCode) {
    super(message);
  }
}
