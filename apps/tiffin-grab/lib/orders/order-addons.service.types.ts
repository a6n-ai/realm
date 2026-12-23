
export type AddonQuote = {
  openTiffins: number;
  lines: { label: string; amount: number }[];
  addonSubtotal: number;
  taxTotal: number;
  amountDue: number;
  newTotal: number;
};

export type AddonLinkShare = { paymentPublicId: string; payUrl: string; message: string };
