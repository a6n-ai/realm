import { createServerFn } from "@tanstack/react-start";
import { couponsPageData, discountLogsPageData, editCouponPageData, newCouponPageData } from "@/lib/discounts/coupons.page-data";
import { guard } from "./guarded";

const id = (raw: unknown) => {
  if (typeof raw !== "string" || raw.length > 64) throw new Error("Bad request");
  return raw;
};

// Every handler below asks for discount:read first: the Next layout of /dashboard/discounts did, before each page.

/** The area's gate: the layout route runs it before any child loader. */
export const checkDiscountsAccess = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ discount: ["read"] });
  return null;
});

export const loadCoupons = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ discount: ["read"] });
  return couponsPageData();
});

export const loadNewCoupon = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ discount: ["read"] });
  await guard({ discount: ["create"] });
  return newCouponPageData();
});

export const loadEditCoupon = createServerFn({ method: "GET" })
  .validator(id)
  .handler(async ({ data }) => {
    await guard({ discount: ["read"] });
    await guard({ discount: ["update"] });
    return editCouponPageData(data);
  });

export const loadDiscountLogs = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ discount: ["read"] });
  return discountLogsPageData();
});
